import assert from "node:assert/strict";
import test from "node:test";

import {
  blockedBy,
  finishedInside,
  canDrop,
  NO_FILTERS,
  UNASSIGNED,
  filterItems,
  heatLevel,
  heatOf,
  isFiltering,
  nextStates,
  progressOf,
  sortByUrgency,
  stateBeforeReview,
  toggled,
  typesFor,
} from "../services/board.ts";
import type { WorkItem, WorkflowState } from "../types/api.types.ts";

const state = (id: string, category?: string, extra = {}): WorkflowState => ({
  id,
  workflowId: "wf",
  name: id,
  position: 0,
  isInitial: false,
  isTerminal: false,
  ...(category && { category }),
  ...extra,
});

const states = [
  state("backlog", "BACKLOG"),
  state("doing", "STARTED"),
  state("review", "STARTED"),
  state("done", "COMPLETED"),
  state("canceled", "CANCELED"),
];

const item = (id: string, extra: Partial<WorkItem> = {}): WorkItem => ({
  id,
  title: id,
  ...extra,
});

test("board: a state is cold, hot or cool by its category, whatever it is called", () => {
  assert.deepEqual(states.map(heatOf), ["cold", "hot", "hot", "cool", "dropped"]);
  assert.equal(heatOf(state("Shipped", undefined, { isTerminal: true })), "cool");
  assert.equal(heatOf(state("Ideas", undefined, { isInitial: true })), "cold");
  assert.equal(heatOf(state("Middle")), "hot");
});

test("board: later states in progress are further along", () => {
  const levels = states.map((candidate) => heatLevel(candidate, states));
  assert.equal(levels[0], 0);
  assert.ok(levels[1]! > 0 && levels[1]! < levels[2]! && levels[2]! < 1);
  assert.equal(levels[3], 1);
});

test("board: an item is blocked by what is not finished, until it is finished itself", () => {
  const waiting = item("a", { workflowStateId: "backlog", blockerIds: ["b", "c", "d", "gone"] });
  const others = [
    item("b", { key: "CR-2", workflowStateId: "doing" }),
    item("c", { key: "CR-3", workflowStateId: "done" }),
    item("d", { key: "CR-4", workflowStateId: "canceled" }),
  ];
  assert.deepEqual(blockedBy(waiting, [waiting, ...others], states), ["CR-2"]);
  assert.deepEqual(blockedBy({ ...waiting, workflowStateId: "done" }, others, states), []);
  // An older API sends none.
  assert.deepEqual(blockedBy(item("e"), others, states), []);
});

test("board: an epic with nothing left to do in it is pointed out until it is finished", () => {
  const epic = item("e", { type: "EPIC", workflowStateId: "doing" });
  const inside = (id: string, workflowStateId: string, more = {}) =>
    item(id, { parentId: "e", workflowStateId, ...more });
  const found = (...items: ReturnType<typeof item>[]) => [...finishedInside(items, states)];

  assert.deepEqual(found(epic, inside("a", "done"), inside("b", "canceled")), ["e"]);
  assert.deepEqual(found(epic, inside("a", "done"), inside("b", "review")), []);
  assert.deepEqual(found(epic, inside("a", "done"), inside("b", "backlog", { ideaSince: "2026-12-01" })), ["e"]);
  // Nothing in it, or nothing that was done: no reason to call it finished.
  assert.deepEqual(found(epic), []);
  assert.deepEqual(found(epic, inside("a", "canceled")), []);
  assert.deepEqual(found({ ...epic, workflowStateId: "done" }, inside("a", "done")), []);
});

test("board: a review column can be added after the only state in progress", () => {
  assert.equal(stateBeforeReview(states), null);
  assert.equal(stateBeforeReview(states.filter(({ id }) => id !== "review"))?.id, "doing");
  assert.equal(stateBeforeReview([]), null);
});

test("board: only the workflow's own transitions are offered", () => {
  const transition = (fromStateId: string, toStateId: string) => ({
    id: `${fromStateId}-${toStateId}`,
    workflowId: "wf",
    fromStateId,
    toStateId,
  });
  const workflow = {
    workflow: { id: "wf", workspaceId: "w", name: "wf", isDefault: true },
    states,
    transitions: [transition("doing", "done"), transition("doing", "backlog")],
  };

  assert.deepEqual(
    nextStates({ workflowStateId: "doing" }, workflow).map(({ id }) => id),
    ["backlog", "done"],
  );
  assert.deepEqual(nextStates({ workflowStateId: "done" }, workflow), []);
  assert.deepEqual(nextStates({}, workflow), []);
  assert.deepEqual(nextStates({ workflowStateId: "doing" }, null), []);
});

test("board: filters combine, and text looks in the key and the parent too", () => {
  const items = [
    item("epic", { title: "Payments", type: "EPIC", key: "CR-1" }),
    item("bug", { title: "Double click", type: "BUG", priority: "URGENT", parentId: "epic", assigneeUserId: "u1", key: "CR-2" }),
    item("task", { title: "Receipt", description: "Send by mail" }),
  ];
  const ids = (filters: Partial<typeof NO_FILTERS>) =>
    filterItems(items, { ...NO_FILTERS, ...filters }).map(({ id }) => id);

  assert.deepEqual(ids({}), ["epic", "bug", "task"]);
  assert.deepEqual(ids({ text: "cr-2" }), ["bug"]);
  assert.deepEqual(ids({ text: "click PAY" }), ["bug"], "any order, any case, parent title");
  assert.deepEqual(ids({ text: "mail" }), ["task"]);
  assert.deepEqual(ids({ types: ["TASK", "BUG"] }), ["bug", "task"]);
  assert.deepEqual(ids({ priorities: ["MEDIUM"] }), ["epic", "task"], "no priority means medium");
  assert.deepEqual(ids({ assignees: [UNASSIGNED] }), ["epic", "task"]);
  assert.deepEqual(ids({ assignees: ["u1", UNASSIGNED], types: ["BUG"] }), ["bug"]);

  assert.equal(isFiltering(NO_FILTERS), false);
  assert.equal(isFiltering({ ...NO_FILTERS, text: "  " }), false);
  assert.equal(isFiltering({ ...NO_FILTERS, assignees: ["u1"] }), true);
});

test("board: most urgent first, then newest", () => {
  const items = [
    item("low", { priority: "LOW", createdAt: "2026-03-01" }),
    item("old", { createdAt: "2026-01-01" }),
    item("new", { createdAt: "2026-02-01" }),
    item("urgent", { priority: "URGENT", createdAt: "2025-01-01" }),
  ];
  assert.deepEqual(sortByUrgency(items).map(({ id }) => id), ["urgent", "new", "old", "low"]);
  const dated = items.map((item) => (item.id === "old" ? { ...item, dueDate: "2027-01-31" } : item));
  assert.deepEqual(sortByUrgency(dated).map(({ id }) => id), ["urgent", "old", "new", "low"]);
  const chosen = items.map((item) =>
    ["low", "old"].includes(item.id) ? { ...item, nextSince: `2026-12-3${item.id === "low" ? 1 : 0}T00:00:00Z` } : item,
  );
  assert.deepEqual(sortByUrgency(chosen).map(({ id }) => id), ["low", "old", "urgent", "new"]);
  assert.equal(items[0]!.id, "low", "the list given is not reordered");
});

test("board: progress leaves canceled work out of the total", () => {
  const items = ["done", "done", "doing", "backlog", "canceled"].map((id, index) =>
    item(String(index), { workflowStateId: id }),
  );
  assert.deepEqual(progressOf(items, states), {
    cold: 1, hot: 1, cool: 2, dropped: 1, total: 4,
  });
});

test("board: an item that only groups others is not counted", () => {
  const items = [
    item("epic", { type: "EPIC", workflowStateId: "backlog" }),
    item("inside", { parentId: "epic", workflowStateId: "done" }),
    item("alone", { type: "EPIC", workflowStateId: "backlog" }),
  ];
  assert.deepEqual(progressOf(items, states), {
    cold: 1, hot: 0, cool: 1, dropped: 0, total: 2,
  });
});

test("board: an idea is not counted, and does not turn its epic into a group", () => {
  const items = [
    item("epic", { type: "EPIC", workflowStateId: "backlog" }),
    item("idea", { parentId: "epic", workflowStateId: "backlog", ideaSince: "2026-12-30T10:00:00Z" }),
  ];
  assert.deepEqual(progressOf(items, states), {
    cold: 1, hot: 0, cool: 0, dropped: 0, total: 1,
  });
});

test("board: toggled adds and removes", () => {
  assert.deepEqual(toggled(["a"], "b"), ["a", "b"]);
  assert.deepEqual(toggled(["a", "b"], "a"), ["b"]);
});

test("board: an item can only become what still holds everything in it", () => {
  const all = [
    item("epic", { type: "EPIC" }),
    item("feature", { type: "FEATURE", parentId: "epic" }),
    item("task", { type: "TASK", parentId: "feature" }),
  ];
  assert.deepEqual(typesFor(all[0]!, all), ["EPIC"]);
  assert.deepEqual(typesFor(all[1]!, all), ["FEATURE", "EPIC"]);
  assert.deepEqual(typesFor(all[2]!, all), ["TASK", "BUG", "FEATURE", "EPIC"]);
});

test("deciding against an item is no step on the way, and only for what is open", () => {
  const workflow = {
    workflow: { id: "wf", workspaceId: "w", name: "Default", isDefault: true },
    states,
    transitions: [
      { id: "1", workflowId: "wf", fromStateId: "backlog", toStateId: "doing" },
      { id: "2", workflowId: "wf", fromStateId: "backlog", toStateId: "canceled" },
      { id: "3", workflowId: "wf", fromStateId: "canceled", toStateId: "backlog" },
    ],
  } as unknown as Parameters<typeof nextStates>[1];
  assert.deepEqual(nextStates({ workflowStateId: "backlog" }, workflow).map(({ id }) => id), ["doing"]);
  assert.deepEqual(nextStates({ workflowStateId: "canceled" }, workflow).map(({ id }) => id), ["backlog"]);
  assert.deepEqual(
    states.map(({ id }) => canDrop(item("a", { workflowStateId: id }), states)),
    [true, true, true, false, false],
  );
});
