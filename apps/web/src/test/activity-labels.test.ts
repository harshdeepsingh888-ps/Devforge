import assert from "node:assert/strict";
import test from "node:test";

import {
  describeChangeOf,
  UNKNOWN_PERSON,
  describeHistoryAction,
  formatWhen,
  mergeActivity,
  personLabel,
  commitLabel,
  readDetails,
  throughAssistant,
  replacedDescription,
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

const details = (...changes: object[]) => JSON.stringify({ changes });
const updated = (metadataJson: string | null, more: object = {}) =>
  describeHistoryAction({ action: "UPDATED", actorUserId: "dana", metadataJson, ...more }, CONTEXT);

test("activity: an edit says what changed, from what, to what", () => {
  const cases: [object, string][] = [
    [{ field: "title", from: "A", to: "B" }, "renamed it from “A” to “B”"],
    [{ field: "priority", from: "MEDIUM", to: "URGENT" }, "changed the priority from Medium to Urgent"],
    [{ field: "storyPoints", from: null, to: 5 }, "set the points to 5"],
    [{ field: "storyPoints", from: 5, to: 0 }, "changed the points from 5 to 0"],
    [{ field: "storyPoints", from: 0, to: null }, "removed the points (0)"],
    [{ field: "team", from: null, to: "Web" }, "gave it to the team Web"],
    [{ field: "team", from: "Web", to: null }, "took it off the team Web"],
    [{ field: "parent", from: null, to: "SHO-1 Payments" }, "moved it under SHO-1 Payments"],
    [{ field: "parent", from: "SHO-1 Payments", to: null }, "took it out of SHO-1 Payments"],
    [{ field: "description", from: null, isEmptyNow: false }, "wrote the description"],
    [{ field: "description", from: "Old", isEmptyNow: false }, "changed the description"],
    [{ field: "description", from: "Old", isEmptyNow: true }, "removed the description"],
    [{ field: "type", from: "TASK", to: "BUG" }, "changed the type from Task to Bug"],
  ];
  for (const [change, phrase] of cases) assert.equal(updated(details(change)), phrase);

  assert.equal(
    updated(details(cases[0]![0], cases[2]![0], cases[10]![0])),
    "renamed it from “A” to “B”, set the points to 5 and changed the description",
  );
});

test("activity: an assignment names both people, and never shows an id", () => {
  const assigned = (more: object) => updated(details({ field: "assignee" }), more);

  assert.equal(assigned({ toAssigneeUserId: "me" }), "assigned it to you");
  assert.equal(
    assigned({
      fromAssigneeUserId: "left",
      fromAssignee: { id: "left", displayName: "Lee" },
      toAssigneeUserId: "dana",
    }),
    "assigned it to themselves, not Lee any more",
  );
  assert.equal(assigned({ fromAssigneeUserId: "dana", actorUserId: "x" }), "removed Dana as the assignee");
  assert.equal(assigned({ fromAssigneeUserId: "me", actorUserId: "me" }), "removed yourself as the assignee");
  assert.equal(assigned({ toAssigneeUserId: "secret-id" }), "assigned it to someone");
});

test("activity: details that cannot be read fall back to the plain phrase", () => {
  for (const broken of [
    null,
    "",
    "{",
    "null",
    "[]",
    '"text"',
    '{"changes":5}',
    '{"changes":[null,3,{}]}',
    details({ field: "from-a-newer-version", from: 1, to: 2 }),
  ]) {
    assert.equal(updated(broken), "updated the details", String(broken));
  }
});

test("activity: the replaced description can be read again", () => {
  const entry = (from: unknown) => ({ metadataJson: details({ field: "description", from }) });
  assert.equal(replacedDescription(entry("Old text")), "Old text");
  for (const nothing of [null, "", "  ", 5]) assert.equal(replacedDescription(entry(nothing)), null);
  assert.equal(replacedDescription({ metadataJson: null }), null);
});

test("activity: a move made by a commit names the commit", () => {
  const by = (commit: unknown, via = "commit") =>
    commitLabel({ metadataJson: JSON.stringify({ via, commit }) });
  assert.equal(by({ sha: "1a2b3c4d5e6f", by: "Lee" }), "Commit 1a2b3c4 by Lee");
  assert.equal(by({ sha: "1a2b3c4d5e6f", by: "" }), "Commit 1a2b3c4");
  for (const nothing of [null, {}, { sha: 7 }]) assert.equal(by(nothing), null);
  assert.equal(by({ sha: "1a2b3c4" }, "assistant"), null);
  assert.equal(commitLabel({ metadataJson: null }), null);
});

test("activity: choosing what comes next has its words", () => {
  assert.equal(updated(details({ field: "next", to: true })), "chose it to be done next");
  assert.equal(updated(details({ field: "next", to: false })), "took it off what comes next");
});

test("activity: ideas are named as such", () => {
  assert.equal(updated(details({ field: "idea", to: true })), "put it with the ideas");
  assert.equal(updated(details({ field: "idea", to: false })), "made it real work");
  const created = (metadataJson: string | null) => updated(metadataJson, { action: "CREATED" });
  assert.equal(created(details({ field: "idea", to: true })), "wrote this down as an idea");
  assert.equal(created(null), "created this item");
  assert.equal(created(details({ field: "state", to: "Done" })), "created this item as Done");
});

test("activity: what an assistant did is marked", () => {
  assert.equal(readDetails({ metadataJson: '{"via":"assistant"}' }).isByAssistant, true);
  assert.equal(readDetails({ metadataJson: details({ field: "title" }) }).isByAssistant, false);
  const named = readDetails({ metadataJson: '{"via":"assistant","assistant":"Claude Code"}' });
  assert.equal(throughAssistant(named), " through Claude Code");
  assert.equal(throughAssistant(readDetails({ metadataJson: '{"via":"assistant"}' })), " through an assistant");
  assert.equal(throughAssistant(readDetails({})), "");
});

test("activity: edits that say what changed are never folded together", () => {
  const edit = (id: string, day: number, metadataJson: string | null = null) => ({
    id,
    action: "UPDATED",
    actorUserId: "a",
    metadataJson,
    createdAt: `2026-01-0${day}T00:00:00Z`,
  });
  const title = details({ field: "title", from: "A", to: "B" });

  assert.deepEqual(
    mergeActivity([], [edit("old1", 1), edit("old2", 2), edit("new1", 3, title), edit("new2", 4, title)]).map(
      (entry) => entry.kind === "change" && entry.change.id,
    ),
    ["new2", "new1", "old2"],
  );
});

test("activity: boxes ticked one after the other are one line, a changed text is not", () => {
  const change = (id: string, minute: number, from: string, actorUserId = "a") => ({
    id,
    action: "UPDATED",
    actorUserId,
    createdAt: `2026-01-01T00:0${minute}:00Z`,
    metadataJson: details({ field: "description", from }),
  });
  const merged = mergeActivity(
    [],
    [
      change("wrote", 0, ""),
      change("text", 1, "- [ ] a\n- [ ] b"),
      change("tick1", 2, "- [ ] a\n- [ ] c"),
      change("tick2", 3, "- [x] a\n- [ ] c"),
      change("theirs", 4, "- [x] a\n- [x] c", "b"),
    ],
    "- [ ] a\n- [x] c",
  );
  assert.deepEqual(
    merged.map((entry) => entry.kind === "change" && [entry.change.id, entry.isTicking]),
    [["theirs", true], ["tick2", true], ["text", false], ["wrote", false]],
  );
});

test("activity: in a list about many items, an entry is a whole sentence", () => {
  const entry = { action: "TRANSITIONED", actorUserId: "a", actor: { id: "a", displayName: "Ada" } };
  assert.equal(
    describeChangeOf({ ...entry, fromState: "Backlog", toState: "Done" }),
    "Ada moved it from Backlog to Done",
  );
  const byTool = { metadataJson: JSON.stringify({ via: "assistant" }) };
  assert.equal(
    describeChangeOf({ ...entry, ...byTool, action: "CREATED" }, 12),
    "Ada created 12 items through an assistant",
  );
  const built = { metadataJson: JSON.stringify({ changes: [{ field: "state", to: "Done" }], via: "assistant" }) };
  assert.equal(
    describeChangeOf({ ...entry, ...built, action: "CREATED" }, 3),
    "Ada created 3 items as Done through an assistant",
  );
  const byCommit = { metadataJson: JSON.stringify({ via: "commit", commit: { sha: "1a2b3c4d5e", by: "Lee" } }) };
  assert.equal(
    describeChangeOf({ ...entry, ...byCommit, fromState: null, toState: "Done" }),
    "Commit 1a2b3c4 by Lee moved it to Done",
  );
});

test("activity: a due date is named as a day, whatever the time zone", () => {
  const said = (from: unknown, to: unknown) =>
    describeHistoryAction(
      { action: "UPDATED", actorUserId: "a", metadataJson: details({ field: "dueDate", from, to }) },
      { currentUserId: "a", states: [], members: [] },
    );
  assert.match(said(null, "2027-01-31"), /^set the due date to .*31.*2027/);
  assert.match(said("2027-01-31", "2027-02-01"), /^changed the due date from .*31.* to .*1.*2027/);
  assert.match(said("2027-01-31", null), /^removed the due date \(.*31.*\)$/);
});

test("activity: an item that went to another project says from where to where", () => {
  const said = (from: unknown, to: unknown) =>
    describeHistoryAction(
      { action: "UPDATED", actorUserId: "a", metadataJson: details({ field: "project", from, to }) },
      { currentUserId: "a", states: [], members: [] },
    );
  assert.equal(said("Shop (SHO-4)", "App (APP-1)"), "moved it from Shop (SHO-4) to App (APP-1)");
  assert.equal(said(null, 3), "moved it to another project");
});

test("activity: what blocks an item is named", () => {
  const said = (from: unknown, to: unknown) =>
    describeHistoryAction(
      { action: "UPDATED", actorUserId: "a", metadataJson: details({ field: "blockedBy", from, to }) },
      { currentUserId: "a", states: [], members: [] },
    );
  assert.equal(said(null, "CR-3 Endpoint"), "marked it as blocked by CR-3 Endpoint");
  assert.equal(said("CR-3 Endpoint", null), "took CR-3 Endpoint off as a blocker");
});
