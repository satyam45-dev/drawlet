import { createHash, createPublicKey, randomBytes, type JsonWebKey, type KeyObject } from "node:crypto";
import jwt from "jsonwebtoken";

export const googleEnabled = () => !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);

// RENDER_EXTERNAL_URL is set by Render; never the Host header, a caller controls that
const redirectUri = () => {
  const base = process.env.SERVER_URL ?? process.env.RENDER_EXTERNAL_URL ?? `http://localhost:${process.env.PORT || 8080}`;
  return `${base.replace(/\/+$/, "")}/auth/google/callback`;
};

export const randomToken = () => randomBytes(32).toString("base64url");

export function consentUrl(state: string, verifier: string, nonce: string): string {
  return `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!,
    redirect_uri: redirectUri(),
    response_type: "code",
    scope: "openid email profile",
    state,
    nonce,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    prompt: "select_account",
  })}`;
}

export type GoogleUser = { email: string; name: string };

// throws unless Google signed this token, for this app, for this login, with an email it has verified
export function readIdToken(idToken: string, key: KeyObject, clientId: string, nonce: string): GoogleUser {
  const claims = jwt.verify(idToken, key, {
    algorithms: ["RS256"],
    audience: clientId,
    issuer: ["https://accounts.google.com", "accounts.google.com"],
    nonce,
  }) as jwt.JwtPayload;
  if (claims.email_verified !== true || typeof claims.email !== "string") throw new Error("google email is not verified");
  const email = claims.email.toLowerCase();
  const name = typeof claims.name === "string" ? claims.name.trim().slice(0, 100) : "";
  return { email, name: name || email.split("@")[0]! };
}

const getJson = async (url: string, init?: RequestInit) => {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`google answered ${res.status}`);
  return res.json();
};

export async function exchangeCode(code: string, verifier: string, nonce: string): Promise<GoogleUser> {
  const clientId = process.env.GOOGLE_CLIENT_ID!;
  const { id_token: idToken } = (await getJson("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: process.env.GOOGLE_CLIENT_SECRET!,
      code,
      code_verifier: verifier,
      redirect_uri: redirectUri(),
      grant_type: "authorization_code",
    }),
  })) as { id_token: string };

  const kid = jwt.decode(idToken, { complete: true })?.header.kid;
  const { keys } = (await getJson("https://www.googleapis.com/oauth2/v3/certs")) as { keys: (JsonWebKey & { kid: string })[] };
  const jwk = keys.find((k) => k.kid === kid);
  if (!jwk) throw new Error("google signed with an unknown key");
  return readIdToken(idToken, createPublicKey({ key: jwk, format: "jwk" }), clientId, nonce);
}
