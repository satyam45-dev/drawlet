import { test, before } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { seal } from "./crypto.ts";
import { resolveCredential, NEEDS_KEY } from "./credentials.ts";

const pref = {
  credentialId: null,
  modelDiagram: "gpt-5-nano",
  modelEvaluate: null,
  modelEdit: null,
  modelChat: null,
};

before(() => {
  process.env.AI_KEY_ENCRYPTION_KEY = randomBytes(32).toString("base64");
});

test("the user's credential is used, with the per-task model", () => {
  const cred = { ...seal("sk-user-key"), id: "c1", provider: "openai" };
  const r = resolveCredential("diagram", pref, cred);
  assert.equal(r.apiKey, "sk-user-key");
  assert.equal(r.credentialId, "c1");
  assert.equal(r.model, "gpt-5-nano");
  assert.equal(resolveCredential("chat", pref, cred).model, undefined);
});

test("without the user's own key, AI is refused even when the server has one", () => {
  process.env.OPENAI_API_KEY = "sk-platform-key";
  try {
    assert.throws(() => resolveCredential("diagram", pref, null), (err: Error) => err.message === NEEDS_KEY);
  } finally {
    delete process.env.OPENAI_API_KEY;
  }
});
