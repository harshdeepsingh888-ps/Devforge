/* How each assistant is connected. No React. */

export type AssistantKind = "claude" | "codex" | "gemini" | "other";

export const ASSISTANTS: { kind: AssistantKind; label: string }[] = [
  { kind: "claude", label: "Claude Code" },
  { kind: "codex", label: "Codex" },
  { kind: "gemini", label: "Gemini CLI" },
  { kind: "other", label: "Another one" },
];

/** What every assistant connects to. */
export const assistantAddress = (origin: string): string => `${origin}/mcp`;

/**
 * Adds DevForge to an assistant that is used in a terminal. Claude Code and Codex then
 * open the browser to sign in; Gemini CLI does so when asked with GEMINI_SIGN_IN.
 * Always for every folder on the computer, because one workspace holds the projects of
 * several repositories. The semicolon works in PowerShell and on a Mac or Linux.
 */
export const signInCommand = (
  kind: Exclude<AssistantKind, "other">,
  origin: string,
): string => {
  const address = assistantAddress(origin);
  switch (kind) {
    case "claude":
      return `claude mcp add --scope user --transport http devforge ${address}; claude mcp login devforge`;
    case "codex":
      return `codex mcp add devforge --url ${address}`;
    case "gemini":
      return `gemini mcp add --scope user --transport http devforge ${address}`;
  }
};

export const GEMINI_SIGN_IN = "/mcp auth devforge";

/** The same for Claude Code with a key, which needs no browser. */
export const claudeKeyCommand = (origin: string, key: string): string =>
  `claude mcp add --scope user --transport http devforge ${assistantAddress(origin)} --header "${keyHeader(key)}"`;

/** What an assistant that is given a key has to send along. */
export const keyHeader = (key: string): string => `Authorization: Bearer ${key}`;

/** "Claude Code" for "Claude Code (devforge)", "Gemini CLI" for "Gemini CLI MCP Client". */
export const assistantLabel = (clientName: string): string =>
  clientName.replace(/ \([^()]*\)$/, "").replace(/ MCP Client$/i, "");
