import assert from "node:assert/strict";
import { test } from "node:test";

import { readItemDraft, writeItemDraft } from "../services/new-item-draft.ts";

test("new item: what was begun is read back", () => {
  const draft = { title: "", description: "Line one\n\n“Two”" };
  assert.deepEqual(readItemDraft(writeItemDraft(draft)), draft);
});

test("new item: an empty form leaves nothing behind", () => {
  assert.equal(writeItemDraft({ title: " ", description: "\n" }), null);
  for (const odd of [null, "", "no", "null", "[]", '{"title":1,"description":"x"}']) {
    assert.equal(readItemDraft(odd), null);
  }
});
