import assert from "node:assert/strict";
import { test } from "node:test";

import { tooLongMessage } from "../services/text-limits.ts";

test("limits: a text that fits needs no message, one that does not says by how much", () => {
  assert.equal(tooLongMessage("", 5), null);
  assert.equal(tooLongMessage("12345", 5), null);
  assert.equal(tooLongMessage("123456", 5), "1 character too long. At most 5 fit.");
  assert.equal(tooLongMessage("x".repeat(6_200), 5_000), "1,200 characters too long. At most 5,000 fit.");
});
