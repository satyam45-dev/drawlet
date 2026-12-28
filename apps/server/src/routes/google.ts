import { Router, type Response } from "express";
import bcrypt from "bcrypt";
import { prismaClient } from "@repo/db/client";
import { signToken } from "../lib/auth";
import { consentUrl, exchangeCode, googleEnabled, randomToken } from "../lib/google";
import { log } from "../lib/log";
import { findUserByEmail, webUrl } from "./auth";

export const google: Router = Router();

const COOKIE = "google_login";
const cookieOptions = {
  httpOnly: true,
  sameSite: "lax", // still sent on google's top-level redirect back
  secure: process.env.NODE_ENV === "production",
  path: "/auth/google",
} as const;

const failed = (res: Response, reason: "google_cancelled" | "google_failed") =>
  res.redirect(`${webUrl() ?? ""}/sign-in?error=${reason}`);

google.get("/enabled", (_req, res) => void res.json({ enabled: googleEnabled() && !!webUrl() }));

google.get("/", (req, res) => {
  if (!googleEnabled() || !webUrl()) return void failed(res, "google_failed");
  // made by the tab that started this; that tab checks it before accepting the login
  const tab = String(req.query.tab ?? "");
  if (!/^[\w-]{1,64}$/.test(tab)) return void failed(res, "google_failed");

  const [state, verifier, nonce] = [randomToken(), randomToken(), randomToken()];
  res.cookie(COOKIE, [state, verifier, nonce, tab].join("."), { ...cookieOptions, maxAge: 10 * 60_000 });
  return void res.redirect(consentUrl(state, verifier, nonce));
});

google.get("/callback", async (req, res) => {
  const saved = req.headers.cookie?.match(new RegExp(`(?:^|; )${COOKIE}=([^;]+)`))?.[1] ?? "";
  res.clearCookie(COOKIE, cookieOptions);
  res.setHeader("Cache-Control", "no-store");

  const [state, verifier, nonce, tab] = saved.split(".");
  if (!googleEnabled() || !state || !verifier || !nonce || !tab || req.query.state !== state) return void failed(res, "google_failed");
  if (req.query.error) return void failed(res, "google_cancelled");
  if (typeof req.query.code !== "string") return void failed(res, "google_failed");

  try {
    const who = await exchangeCode(req.query.code, verifier, nonce);
    const user = (await findUserByEmail(who.email)) ?? (await createUser(who));
    // in the fragment, so the token never reaches a server log
    const login = new URLSearchParams({ tab, token: signToken(user.id, user.password), name: user.name, userId: user.id });
    return void res.redirect(`${webUrl()}/auth/callback#${login}`);
  } catch (err) {
    log("error", "google_login_failed", { message: err instanceof Error ? err.message : String(err) });
    return void failed(res, "google_failed");
  }
});

async function createUser({ email, name }: { email: string; name: string }) {
  // nobody knows this password; "forgot password" replaces it with a real one
  const password = await bcrypt.hash(randomToken(), 10);
  try {
    return await prismaClient.user.create({ data: { email, name, password } });
  } catch (err) {
    // two tabs at once: the other one made the account
    const user = (err as { code?: string }).code === "P2002" ? await findUserByEmail(email) : null;
    if (user) return user;
    throw err;
  }
}
