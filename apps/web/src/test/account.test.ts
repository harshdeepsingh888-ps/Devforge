import test from "node:test";
import assert from "node:assert/strict";

import {
  claudeCodeCommand,
  fillRequest,
  claudeSignInCommand,
  passwordChangedMessage,
  passwordProblem,
} from "../services/account.ts";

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

test("@devforge/web: Account — other devices and keys are only mentioned when there were any", () => {
  assert.equal(passwordChangedMessage(0, 0), "Your password is changed.");
  assert.match(passwordChangedMessage(2, 0), /signed out within 15 minutes\.$/);
  assert.match(passwordChangedMessage(0, 1), /changed\. Claude is disconnected/);
});

test("@devforge/web: Account — the request to fill a project names it", () => {
  assert.match(fillRequest("Agent Race"), /this repository.*project "Agent Race"/);
});

test("@devforge/web: Account — the command to sign in holds no secret", () => {
  assert.equal(
    claudeSignInCommand("https://forge.example"),
    "claude mcp add --scope user --transport http devforge https://forge.example/mcp; claude mcp login devforge",
  );
});

test("@devforge/web: Account — the command quotes the key and names this site", () => {
  assert.equal(
    claudeCodeCommand("https://devforge.test", "devforge_abc"),
    'claude mcp add --scope user --transport http devforge https://devforge.test/mcp --header "Authorization: Bearer devforge_abc"',
  );
});
