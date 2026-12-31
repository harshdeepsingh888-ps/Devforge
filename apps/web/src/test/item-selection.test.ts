import assert from "node:assert/strict";
import test from "node:test";

import { afterTick, assigneesOf, changedLabel, refusedLabel } from "../services/item-selection.ts";

const ORDER = ["a", "b", "c", "d", "e"];
const tick = (ticked: string[], id: string, last: string | null, isRange = false): string[] =>
  [...afterTick(new Set(ticked), ORDER, id, last, isRange)].sort();

test("@devforge/web: Ticks — a click changes one, Shift everything up to it", () => {
  assert.deepEqual(tick([], "b", null), ["b"]);
  assert.deepEqual(tick(["b", "c"], "b", "c"), ["c"]);
  assert.deepEqual(tick(["b"], "d", "b", true), ["b", "c", "d"]);
  assert.deepEqual(tick(["d"], "b", "d", true), ["b", "c", "d"]);
  assert.deepEqual(tick(["a", "b", "c", "d"], "d", "b", true), ["a"]);
  // The one clicked last is not in the list any more.
  assert.deepEqual(tick([], "b", "gone", true), ["b"]);
  assert.deepEqual(tick([], "b", null, true), ["b"]);
});

test("@devforge/web: Ticks — what was done is said in words", () => {
  assert.equal(changedLabel(1, 0), "1 item changed.");
  assert.equal(changedLabel(8, 2), "8 items changed. 2 were like that already.");
  assert.equal(changedLabel(0, 3), "Nothing to change.");
  assert.equal(changedLabel(0, 0), "Nothing was changed.");
  assert.equal(refusedLabel([]), null);
  assert.equal(refusedLabel(["A is done already."]), "1 item not changed. A is done already.");
  assert.equal(refusedLabel(["A.", "B.", "C.", "D.", "E."]), "5 items not changed. A. B. C. And 2 more.");
});

test("what the screen shows about who has an item is sent along", () => {
  const items = [{ id: "a", assigneeUserId: "ada" }, { id: "b" }, { id: "c", assigneeUserId: null }, { id: "d", assigneeUserId: "bo" }];
  assert.deepEqual(assigneesOf(items, ["a", "b", "c"]), { a: "ada", b: null, c: null });
});
