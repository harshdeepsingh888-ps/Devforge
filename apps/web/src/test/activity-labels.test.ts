import assert from "node:assert/strict";
import test from "node:test";

import {
  UNKNOWN_PERSON,
  describeHistoryAction,
  formatWhen,
  mergeActivity,
  personLabel,
  type HistoryContext,
} from "../services/activity-labels.ts";

const STATES = [
  { id: "st-todo", name: "To Do" },
  { id: "st-doing", name: "In Progress" },
];

const CONTEXT: HistoryContext = {
  currentUserId: "me",
  states: STATES,
  members: [
    { userId: "dana", user: { displayName: "Dana" } },
    { userId: "nameless", user: { displayName: "  " } },
    { userId: "no-user", user: null },
  ],
};

test("@devforge/web: Activity labels — your own comments and actions read 'You'", () => {
  assert.equal(
    personLabel({
      person: { id: "me", displayName: "Harsh" },
      userId: "me",
      currentUserId: "me",
    }),
    "You",
  );
  // Even if the server could not name you, the id on the record is enough.
  assert.equal(
    personLabel({ person: null, userId: "me", currentUserId: "me" }),
    "You",
  );
});

test("@devforge/web: Activity labels — someone else is shown by display name", () => {
  assert.equal(
    personLabel({
      person: { id: "dana", displayName: "  Dana  " },
      userId: "dana",
      currentUserId: "me",
    }),
    "Dana",
  );
});

test("@devforge/web: Activity labels — an unnamed person is labelled, never shown by id", () => {
  for (const person of [null, undefined, { id: "x", displayName: "" }, { id: "x", displayName: "   " }]) {
    assert.equal(
      personLabel({ person, userId: "secret-id-123", currentUserId: "me" }),
      UNKNOWN_PERSON,
    );
  }
  // Before the session knows who you are, nobody is "You".
  assert.equal(
    personLabel({ person: null, userId: "u", currentUserId: null }),
    UNKNOWN_PERSON,
  );
});

test("@devforge/web: Activity labels — a status change names both states", () => {
  assert.equal(
    describeHistoryAction(
      { action: "TRANSITIONED", actorUserId: "dana", fromStateId: "st-todo", toStateId: "st-doing" },
      CONTEXT,
    ),
    "moved it from To Do to In Progress",
  );
});

test("@devforge/web: Activity labels — a status change with an unknown state degrades without ids", () => {
  assert.equal(
    describeHistoryAction(
      { action: "TRANSITIONED", actorUserId: "dana", fromStateId: "deleted", toStateId: "st-doing" },
      CONTEXT,
    ),
    "moved it to In Progress",
  );
  assert.equal(
    describeHistoryAction(
      { action: "TRANSITIONED", actorUserId: "dana", fromStateId: "a", toStateId: "b" },
      CONTEXT,
    ),
    "changed its status",
  );
  assert.equal(
    describeHistoryAction({ action: "TRANSITIONED", actorUserId: "dana" }, CONTEXT),
    "changed its status",
  );
});

test("@devforge/web: Activity labels — the plain actions", () => {
  const phrase = (action: string) =>
    describeHistoryAction({ action, actorUserId: "dana" }, CONTEXT);

  assert.equal(phrase("CREATED"), "created this item");
  assert.equal(phrase("COMMENTED"), "commented");
  assert.equal(phrase("UPDATED"), "updated the details");
  assert.equal(phrase("ARCHIVED"), "archived it");
});

test("@devforge/web: Activity labels — an assignment names the assignee only when known", () => {
  assert.equal(
    describeHistoryAction(
      { action: "ASSIGNED", actorUserId: "me", toAssigneeUserId: "dana" },
      CONTEXT,
    ),
    "assigned it to Dana",
  );
  for (const toAssigneeUserId of ["nameless", "no-user", "stranger", null, undefined]) {
    assert.equal(
      describeHistoryAction({ action: "ASSIGNED", actorUserId: "me", toAssigneeUserId }, CONTEXT),
      "changed the assignee",
    );
  }
});

test("@devforge/web: Activity labels — an action this version does not know is not printed raw", () => {
  const text = describeHistoryAction(
    { action: "DROP_TABLE_USERS", actorUserId: "dana" },
    CONTEXT,
  );

  assert.equal(text, "made a change");
  assert.ok(!text.includes("DROP"));
});

test("@devforge/web: Activity labels — a timestamp that is not a date shows nothing", () => {
  assert.equal(formatWhen(undefined), "");
  assert.equal(formatWhen(null), "");
  assert.equal(formatWhen(""), "");
  assert.equal(formatWhen("not a date"), "");
  assert.notEqual(formatWhen("2026-12-07T14:32:00.000Z"), "");
});

test("activity: comments and changes are one list, newest first, each comment once", () => {
  const merged = mergeActivity(
    [{ id: "c1", createdAt: "2026-01-02T00:00:00Z" }],
    [
      { id: "h1", action: "CREATED", actorUserId: "a", createdAt: "2026-01-01T00:00:00Z" },
      { id: "h2", action: "COMMENTED", actorUserId: "a", createdAt: "2026-01-02T00:00:00Z" },
      { id: "h3", action: "TRANSITIONED", actorUserId: "a", createdAt: "2026-01-03T00:00:00Z" },
    ],
  );

  assert.deepEqual(
    merged.map((entry) => (entry.kind === "comment" ? entry.comment.id : entry.change.id)),
    ["h3", "c1", "h1"],
  );
});

test("activity: one person's edits in a row are one line, another person's are not", () => {
  const edit = (id: string, actorUserId: string, day: number) => ({
    id,
    action: "UPDATED",
    actorUserId,
    createdAt: `2026-01-0${day}T00:00:00Z`,
  });

  const merged = mergeActivity(
    [{ id: "c1", createdAt: "2026-01-02T12:00:00Z" }],
    [edit("a1", "a", 1), edit("a2", "a", 2), edit("a3", "a", 3), edit("a4", "a", 4), edit("b1", "b", 5)],
  );

  // The comment separates a2 from a3, so both stretches keep their newest.
  assert.deepEqual(
    merged.map((entry) => (entry.kind === "comment" ? entry.comment.id : entry.change.id)),
    ["b1", "a4", "c1", "a2"],
  );
});
