import assert from "node:assert/strict";
import test from "node:test";

import {
  canPropose,
  decisionRights,
  groupDecisions,
  isComplete,
  readDraft,
} from "../services/decisions.ts";
import type { DecisionStatus, WorkspaceRole } from "../types/api.types.ts";

test("@devforge/web: Decisions — each role gets the buttons the server would honour", () => {
  const allowed = (role: WorkspaceRole | undefined, status: DecisionStatus): string =>
    Object.entries(decisionRights(role, status))
      .filter(([, may]) => may)
      .map(([name]) => name)
      .join(" ");

  assert.equal(allowed("OWNER", "PROPOSED"), "edit decide link");
  assert.equal(allowed("ADMIN", "PROPOSED"), "edit decide link");
  assert.equal(allowed("DEVELOPER", "PROPOSED"), "edit link");
  assert.equal(allowed("DEVELOPER", "ACCEPTED"), "retire link");
  // Decided is decided, whoever asks.
  assert.equal(allowed("OWNER", "REJECTED"), "link");
  assert.equal(allowed("OWNER", "DEPRECATED"), "link");

  for (const status of ["PROPOSED", "ACCEPTED", "REJECTED", "DEPRECATED"] as const) {
    assert.equal(allowed("VIEWER", status), "");
    assert.equal(allowed(undefined, status), "");
  }
  assert.equal(canPropose("VIEWER"), false);
  assert.equal(canPropose("DEVELOPER"), true);
});

test("@devforge/web: Decisions — open proposals lead, order inside a group is kept", () => {
  const groups = groupDecisions([
    { id: 1, status: "ACCEPTED" },
    { id: 2, status: "PROPOSED" },
    { id: 3, status: "ACCEPTED" },
  ]);
  assert.deepEqual(
    groups.map(({ status, decisions }) => [status, decisions.map(({ id }) => id)]),
    [["PROPOSED", [2]], ["ACCEPTED", [1, 3]]],
  );
});

test("@devforge/web: Decisions — every part has to say something", () => {
  const full = { title: "a", context: "b", decision: "c", consequences: "d" };
  assert.equal(isComplete(full), true);
  assert.equal(isComplete({ ...full, consequences: " \n" }), false);
});

test("@devforge/web: Decisions — a broken draft is ignored, a partial one is filled in", () => {
  assert.equal(readDraft(null), null);
  assert.equal(readDraft("{oops"), null);
  assert.equal(readDraft('"text"'), null);
  assert.deepEqual(readDraft('{"title":"Half","context":7}'), {
    title: "Half",
    context: "",
    decision: "",
    consequences: "",
    projectId: "",
    basedOn: "",
  });
});
