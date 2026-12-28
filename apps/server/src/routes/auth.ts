import { Router } from "express";
import bcrypt from "bcrypt";
import { prismaClient } from "@repo/db/client";
import { EmailSchema, PasswordSchema, SignInSchema, SignUpSchema } from "@repo/common/types";
import {
  getUserId,
  bodyOf,
  readResetToken,
  readSignupToken,
  signResetToken,
  signSignupToken,
  signToken,
} from "../lib/auth";
import { mailConfigured, sendMail } from "../lib/mail";
import { clearFailures, lockedFor, recordFailure } from "../lib/signin-limit";
import { mailHtml } from "../lib/mail-html";

export const auth: Router = Router();

const firstIssue = (err: { issues: { message: string }[] }) => err.issues[0]?.message ?? "Incorrect Inputs";

// new accounts are stored lowercased; older ones may have capitals, so fall back to a case-blind match
export const findUserByEmail = async (email: string) =>
  (await prismaClient.user.findUnique({ where: { email } })) ??
  prismaClient.user.findFirst({ where: { email: { equals: email, mode: "insensitive" } } });

// ponytail: in-memory and per process, so one address gets one email a minute; move to redis if there's more than one instance
const lastMailAt = new Map<string, number>();
function mailedRecently(email: string): boolean {
  const now = Date.now();
  if (now - (lastMailAt.get(email) ?? 0) < 60_000) return true;
  if (lastMailAt.size > 10_000) lastMailAt.clear();
  lastMailAt.set(email, now);
  return false;
}

// never build links from the Host header, a caller could point them elsewhere
export function webUrl(): string | null {
  const url = process.env.APP_URL ?? (process.env.NODE_ENV !== "production" ? "http://localhost:3001" : undefined);
  return url?.replace(/\/+$/, "") ?? null;
}

// the base for emailed links; null when this server can't send them
const appUrl = () => (mailConfigured() || process.env.NODE_ENV !== "production" ? webUrl() : null);

type Mail = { subject: string; heading: string; intro: string; button: string; link: string; note: string };

// one source for both bodies: plain text, and html with the link behind a button
async function send(to: string, base: string, m: Mail, tag: string): Promise<boolean> {
  const text = `${m.intro}\n\n${m.link}\n\n${m.note}\n`;
  try {
    const sent = await sendMail(to, m.subject, text, mailHtml({ base, ...m }));
    if (!sent) console.warn(`[${tag}] mail not configured:\n${text}`);
    return true;
  } catch (err) {
    console.error(`[${tag}] send failed`, err);
    return false;
  }
}

const SIGNUP_SENT = { message: "Check your email for a link to finish signing up." };

// step 1: name and email only. The account doesn't exist until the emailed link is opened.
// The answer is the same whether or not the address already has an account.
auth.post("/sign-up", async (req, res) => {
  const parsed = SignUpSchema.safeParse(bodyOf(req));
  if (!parsed.success) return void res.status(400).json({ message: firstIssue(parsed.error) });
  const base = appUrl();
  if (!base) return void res.status(503).json({ message: "Email isn't set up on this server yet." });

  const { email, name } = parsed.data;
  if (mailedRecently(email)) return void res.json(SIGNUP_SENT);

  const existing = await findUserByEmail(email);
  const mail: Mail = existing
    ? {
        subject: "You already have a Drawlet account",
        heading: "You already have an account",
        intro: "Someone, probably you, tried to sign up with this email, but it already has a Drawlet account. Sign in instead.",
        button: "Sign in",
        link: `${base}/sign-in`,
        note: `Forgot your password? Reset it at ${base}/forgot-password`,
      }
    : {
        subject: "Confirm your email for Drawlet",
        heading: "Confirm your email",
        intro: "Use the button below to confirm your email and choose a password for Drawlet.",
        button: "Confirm email",
        link: `${base}/verify-email?token=${encodeURIComponent(signSignupToken(email, name))}`,
        note: "It works for an hour. If you did not sign up, ignore this email; no account is created.",
      };
  const ok = await send(email, base, mail, "sign-up");
  if (!ok) {
    lastMailAt.delete(email); // a retry must really send
    return void res.status(502).json({ message: "Could not send the email. Try again in a minute." });
  }
  return void res.json(SIGNUP_SENT);
});

const SIGNUP_EXPIRED = { message: "This link has expired or was already used. Sign up again for a new one." };

// step 2: the emailed link proves the address; choosing a password creates the account and signs in
auth.post("/complete-sign-up", async (req, res) => {
  const { token, password } = bodyOf(req);
  const claim = typeof token === "string" ? readSignupToken(token) : null;
  if (!claim) return void res.status(400).json(SIGNUP_EXPIRED);
  const pw = PasswordSchema.safeParse(password);
  if (!pw.success) return void res.status(400).json({ message: firstIssue(pw.error) });

  const taken = { message: "This email already has an account. Sign in instead." };
  if (await findUserByEmail(claim.email)) return void res.status(409).json(taken);
  try {
    const user = await prismaClient.user.create({
      data: { email: claim.email, name: claim.name, password: await bcrypt.hash(pw.data, 10) },
    });
    return void res.json({ token: signToken(user.id, user.password), name: user.name, userId: user.id });
  } catch (err) {
    // two tabs opening the same link at once: the unique email lets only one through
    if ((err as { code?: string }).code === "P2002") return void res.status(409).json(taken);
    throw err;
  }
});

auth.post("/sign-in", async (req, res) => {
  const parsed = SignInSchema.safeParse(bodyOf(req));
  if (!parsed.success) return void res.status(400).json({ message: firstIssue(parsed.error) });

  const email = parsed.data.email.toLowerCase();
  const wait = lockedFor(email);
  if (wait > 0) {
    const minutes = Math.max(1, Math.round(wait / 60_000));
    res.setHeader("Retry-After", String(Math.ceil(wait / 1000)));
    return void res.status(429).json({
      message: `Too many wrong passwords for this email. Try again in ${minutes} min, or reset your password.`,
    });
  }

  const user = await findUserByEmail(parsed.data.email);
  const valid = user ? await bcrypt.compare(parsed.data.password, user.password) : false;
  // same message either way so sign-in doesn't reveal which emails exist
  if (!user || !valid) {
    recordFailure(email);
    return void res.status(401).json({ message: "Incorrect email or password!" });
  }
  clearFailures(email);

  return void res.json({ token: signToken(user.id, user.password), name: user.name, userId: user.id });
});

auth.post("/change-password", async (req, res) => {
  const userId = await getUserId(req);
  if (!userId) return void res.status(403).json({ message: "Unauthorized" });

  const { currentPassword, newPassword } = bodyOf(req);
  if (typeof currentPassword !== "string" || !currentPassword) {
    return void res.status(400).json({ message: "Current and new password are required" });
  }
  const pw = PasswordSchema.safeParse(newPassword);
  if (!pw.success) return void res.status(400).json({ message: firstIssue(pw.error) });

  const user = await prismaClient.user.findUnique({ where: { id: userId } });
  if (!user) return void res.status(404).json({ message: "User not found" });
  if (!(await bcrypt.compare(currentPassword, user.password))) {
    return void res.status(400).json({ message: "Current password is incorrect" });
  }

  const password = await bcrypt.hash(pw.data, 10);
  await prismaClient.user.update({ where: { id: userId }, data: { password } });
  return void res.json({ message: "Password changed successfully", token: signToken(userId, password) });
});

const RESET_SENT = { message: "If that email has an account, a reset link is on its way." };

auth.post("/forgot-password", async (req, res) => {
  const email = EmailSchema.safeParse(bodyOf(req).email);
  if (!email.success) return void res.status(400).json({ message: firstIssue(email.error) });
  const base = appUrl();
  if (!base) return void res.status(503).json({ message: "Password reset by email is not set up on this server yet." });
  if (mailedRecently(email.data)) return void res.json(RESET_SENT);

  const user = await findUserByEmail(email.data);
  if (!user) return void res.json(RESET_SENT);

  const token = encodeURIComponent(signResetToken(user.email, user.password));
  const ok = await send(
    user.email,
    base,
    {
      subject: "Reset your Drawlet password",
      heading: "Reset your password",
      intro: "Use the button below to choose a new password for Drawlet.",
      button: "Reset password",
      link: `${base}/reset-password?token=${token}`,
      note: "It works once, for an hour. If you did not ask for it, ignore this email; nothing changes.",
    },
    "forgot-password",
  );
  if (!ok) {
    lastMailAt.delete(email.data);
    return void res.status(502).json({ message: "Could not send the email. Try again in a minute." });
  }
  return void res.json(RESET_SENT);
});

const RESET_EXPIRED = { message: "This reset link has expired or was already used. Ask for a new one." };

auth.post("/reset-password", async (req, res) => {
  const { token, newPassword } = bodyOf(req);
  if (typeof token !== "string" || !token) return void res.status(400).json({ message: "Token and new password are required" });
  const pw = PasswordSchema.safeParse(newPassword);
  if (!pw.success) return void res.status(400).json({ message: firstIssue(pw.error) });

  const claim = readResetToken(token);
  const user = claim && (await prismaClient.user.findUnique({ where: { email: claim.email } }));
  if (!claim || !user || !claim.fresh(user.password)) return void res.status(400).json(RESET_EXPIRED);

  // matching on the old hash keeps the link single-use under concurrent requests
  const { count } = await prismaClient.user.updateMany({
    where: { id: user.id, password: user.password },
    data: { password: await bcrypt.hash(pw.data, 10) },
  });
  if (count !== 1) return void res.status(400).json(RESET_EXPIRED);
  return void res.json({ message: "Password reset successfully" });
});
