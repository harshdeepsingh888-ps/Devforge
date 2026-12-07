import assert from "node:assert/strict";
import test from "node:test";

import {
  openedFromProjectState,
  wasOpenedFromProject,
} from "../services/history-state.ts";
import { resolveSelectedItem } from "../services/work-item-selection.ts";

const ITEM_A = { id: "it-a", title: "A" };
const ITEM_B = { id: "it-b", title: "B" };

function resolve(
  selectedItemId: string | null,
  options: {
    items?: Array<{ id: string; title: string }>;
    itemsLoadedFor?: string | null;
    projectId?: string;
  } = {},
) {
  return resolveSelectedItem({
    selectedItemId,
    items: options.items ?? [ITEM_A, ITEM_B],
    itemsLoadedFor:
      options.itemsLoadedFor === undefined ? "pr-1" : options.itemsLoadedFor,
    projectId: options.projectId ?? "pr-1",
  });
}

test("@devforge/web: Work item selection — no item in the address means nothing is open", () => {
  assert.deepEqual(resolve(null), { state: "none" });
  assert.deepEqual(resolve(null, { itemsLoadedFor: null }), { state: "none" });
});

test("@devforge/web: Work item selection — an item in this project's list opens", () => {
  assert.deepEqual(resolve("it-b"), { state: "open", item: ITEM_B });
});

test("@devforge/web: Work item selection — waits, and never calls a link missing, until the project's items arrive", () => {
  assert.deepEqual(resolve("it-a", { itemsLoadedFor: null }), { state: "waiting" });
  assert.deepEqual(resolve("it-a", { items: [] }) , { state: "missing" });
  assert.deepEqual(resolve("it-a", { items: [], itemsLoadedFor: null }), {
    state: "waiting",
  });
});

test("@devforge/web: Work item selection — another project's items are never read as this one's", () => {
  // The screen stays mounted when the project changes: for one render the
  // list in memory is still the previous project's.
  assert.deepEqual(
    resolve("it-a", { itemsLoadedFor: "pr-old", projectId: "pr-1" }),
    { state: "waiting" },
  );
});

test("@devforge/web: Work item selection — an id that is not in the list is missing, whatever the reason", () => {
  assert.deepEqual(resolve("someone-elses"), { state: "missing" });
  assert.deepEqual(resolve("it-a", { items: [ITEM_B] }), { state: "missing" });
});

test("@devforge/web: History state — only an entry the app pushed from the project is marked", () => {
  assert.equal(wasOpenedFromProject(openedFromProjectState()), true);

  for (const state of [null, undefined, {}, "x", 1, true, [], { devforgeOpenedFromProject: false }, { devforgeOpenedFromProject: "true" }]) {
    assert.equal(wasOpenedFromProject(state), false, JSON.stringify(state));
  }
});
