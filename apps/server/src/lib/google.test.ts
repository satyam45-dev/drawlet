import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import jwt from "jsonwebtoken";
import { readIdToken } from "./google.ts";

const google = generateKeyPairSync("rsa", { modulusLength: 2048 });
const other = generateKeyPairSync("rsa", { modulusLength: 2048 });

const good = { iss: "https://accounts.google.com", aud: "app", nonce: "n1", email: "A@X.test", email_verified: true, name: "Asha" };
const read = (claims: object, key = google.privateKey, expiresIn = 60) =>
  readIdToken(jwt.sign(claims, key, { algorithm: "RS256", expiresIn }), google.publicKey, "app", "n1");

test("a valid google token gives a lowercased email and a name", () => {
  assert.deepEqual(read(good), { email: "a@x.test", name: "Asha" });
  assert.equal(read({ ...good, name: undefined }).name, "a");
});

test("anything not signed by google, for this app and this login, is refused", () => {
  assert.throws(() => read(good, other.privateKey), "wrong key");
  assert.throws(() => read(good, google.privateKey, -60), "expired");
  assert.throws(() => read({ ...good, aud: "another-app" }));
  assert.throws(() => read({ ...good, iss: "https://evil.test" }));
  assert.throws(() => read({ ...good, nonce: "another-login" }));
  assert.throws(() => read({ ...good, email_verified: false }));
});
