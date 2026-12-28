import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { parseRoomId } from "./rooms.ts";

test("a room is found by its random id, never by a number that can be counted through", () => {
  const id = randomUUID();
  assert.equal(parseRoomId(id), id);
  for (const bad of [1, "1", "42", "", null, undefined, `${id}x`, id.slice(1)]) assert.equal(parseRoomId(bad), null);
});
