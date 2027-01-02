import assert from "node:assert/strict";
import test from "node:test";

import {
  assistantLabel,
  claudeKeyCommand,
  keyHeader,
  signInCommand,
} from "../services/assistants.ts";

test("@devforge/web: Assistants — each command names this site and holds no secret", () => {
  const origin = "https://forge.example";
  assert.equal(
    signInCommand("claude", origin),
    "claude mcp add --scope user --transport http devforge https://forge.example/mcp; claude mcp login devforge",
  );
  assert.equal(
    signInCommand("codex", origin),
    "codex mcp add devforge --url https://forge.example/mcp",
  );
  assert.equal(
    signInCommand("gemini", origin),
    "gemini mcp add --scope user --transport http devforge https://forge.example/mcp",
  );
});

test("@devforge/web: Assistants — a key is quoted in the command, and bare in the header", () => {
  assert.equal(
    claudeKeyCommand("https://devforge.test", "devforge_abc"),
    'claude mcp add --scope user --transport http devforge https://devforge.test/mcp --header "Authorization: Bearer devforge_abc"',
  );
  assert.equal(keyHeader("devforge_abc"), "Authorization: Bearer devforge_abc");
});

test("@devforge/web: Assistants — they are called what people call them", () => {
  assert.equal(assistantLabel("Claude Code (devforge)"), "Claude Code");
  assert.equal(assistantLabel("Gemini CLI MCP Client"), "Gemini CLI");
  assert.equal(assistantLabel("Codex"), "Codex");
  assert.equal(assistantLabel("An assistant"), "An assistant");
});
