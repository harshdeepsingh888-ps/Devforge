import test from "node:test";
import assert from "node:assert/strict";

import { passwordChangedMessage, passwordProblem } from "../services/account.ts";

const FORM = { current: "old-password", next: "new-password", repeated: "new-password" };

test("@devforge/web: Account — a password form that can be sent has no problem", () => {
  assert.equal(passwordProblem(FORM), null);
  // Spaces are part of a password and are never trimmed.
  assert.match(passwordProblem({ ...FORM, repeated: "new-password " })!, /not the same\.$/);
});

test("@devforge/web: Account — each mistake is named", () => {
  assert.match(passwordProblem({ ...FORM, next: "short", repeated: "short" })!, /at least 8/);
  assert.match(passwordProblem({ ...FORM, repeated: "" })!, /not the same/);
  assert.match(passwordProblem({ ...FORM, current: "new-password" })!, /same as the current/);
});

test("@devforge/web: Account — other devices are only mentioned when there were any", () => {
  assert.doesNotMatch(passwordChangedMessage(0), /signed out/);
  assert.match(passwordChangedMessage(2), /signed out within 15 minutes/);
});
