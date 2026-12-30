import assert from "node:assert/strict";
import test from "node:test";

import {
  afterSave,
  followStored,
  isOutdated,
  readEditedText,
  type EditedText,
} from "../services/edited-text.ts";

const stored = (text: string) => ({ text, version: `v:${text}` });
const FIRST = stored("First");
const untouched: EditedText = { text: "First", base: FIRST };
const typed: EditedText = { text: "Mine", base: FIRST };

test("edited text: an untouched field shows what others save", () => {
  const theirs = stored("Theirs");
  assert.deepEqual(followStored(untouched, theirs), { text: "Theirs", base: theirs });
  assert.equal(isOutdated(untouched, theirs), false);
});

test("edited text: typed text stays, and says when it is based on an older one", () => {
  const theirs = stored("Theirs");
  assert.equal(followStored(typed, theirs), typed);
  assert.equal(isOutdated(typed, theirs), true);
  assert.equal(isOutdated(typed, FIRST), false);
});

test("edited text: two people who wrote the same have nothing to settle", () => {
  const same = stored("Mine");
  assert.deepEqual(followStored(typed, same), { text: "Mine", base: same });
});

test("edited text: an unchanged field is left alone, so it does not render again", () => {
  assert.equal(followStored(untouched, stored("First")), untouched);
  assert.equal(followStored(typed, stored("First")), typed);
});

test("edited text: what was typed while a save ran is kept on top of it", () => {
  const saved = stored("Mine");
  assert.deepEqual(afterSave(typed, "Mine", saved), { text: "Mine", base: saved });
  assert.deepEqual(afterSave({ text: "Mine, longer", base: FIRST }, "Mine", saved), {
    text: "Mine, longer",
    base: saved,
  });
});

test("edited text: a kept text comes back whole, a broken one not at all", () => {
  assert.deepEqual(readEditedText(JSON.stringify(typed)), typed);
  for (const broken of [null, "", "{", "null", "[]", '{"text":"a"}', '{"text":1,"base":{"text":"a","version":"b"}}']) {
    assert.equal(readEditedText(broken), null, String(broken));
  }
});
