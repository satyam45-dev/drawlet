import { test } from "node:test";
import assert from "node:assert/strict";
import { clearFailures, lockedFor, MAX_FAILURES, recordFailure, WINDOW_MS } from "./signin-limit.ts";

const MIN = 60_000;

test("five wrong passwords lock the address until the oldest ages out", () => {
  const t0 = 1_000_000_000_000;
  for (let i = 0; i < MAX_FAILURES; i++) {
    assert.equal(lockedFor("a@x.test", t0 + i * MIN), 0, `locked after ${i} failures`);
    recordFailure("a@x.test", t0 + i * MIN);
  }
  const now = t0 + MAX_FAILURES * MIN; // failures at 0..4 min, now 5 min
  assert.equal(lockedFor("a@x.test", now), WINDOW_MS - MAX_FAILURES * MIN);
  assert.equal(lockedFor("b@x.test", now), 0, "other addresses are unaffected");
  assert.equal(lockedFor("a@x.test", t0 + WINDOW_MS + 1), 0, "unlocked once the oldest failure aged out");
});

test("a successful sign-in clears the count", () => {
  const t0 = 2_000_000_000_000;
  for (let i = 0; i < MAX_FAILURES; i++) recordFailure("c@x.test", t0);
  assert.ok(lockedFor("c@x.test", t0) > 0);
  clearFailures("c@x.test");
  assert.equal(lockedFor("c@x.test", t0), 0);
});
