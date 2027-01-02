/** An assistant as it introduced itself. Only the addresses were checked. */
export interface AssistantClient {
  name: string;
  redirectUris: string[];
}

const HOSTED_CALLBACK = "https://claude.ai/api/mcp/auth_callback";
const OWN_COMPUTER = new Set(["localhost", "127.0.0.1"]);

const parse = (address: string): URL | null => {
  try {
    return new URL(address);
  } catch {
    return null;
  }
};

function isOnOwnComputer(url: URL): boolean {
  return (
    url.protocol === "http:" &&
    OWN_COMPUTER.has(url.hostname) &&
    !url.username &&
    !url.password &&
    !url.hash
  );
}

/**
 * Where the answer to "Allow" may go: Claude's own address, or a program on the
 * person's own computer. Nobody else can receive a code, however they ask.
 */
export function mayReceiveCodes(address: string): boolean {
  if (address === HOSTED_CALLBACK) return true;
  const url = address.length <= 300 ? parse(address) : null;
  return url !== null && isOnOwnComputer(url);
}

/** A program on a computer gets another port each time, so ports may differ there. */
export function isRegistered(client: AssistantClient, address: string): boolean {
  if (!mayReceiveCodes(address)) return false;
  if (client.redirectUris.includes(address)) return true;

  const withoutPort = (text: string): string | null => {
    const url = parse(text);
    if (!url || !isOnOwnComputer(url)) return null;
    url.port = "";
    return url.href;
  };
  const wanted = withoutPort(address);
  return wanted !== null && client.redirectUris.some((known) => withoutPort(known) === wanted);
}

/** Where a person's answer goes, in words they can check. */
export const receiverOf = (address: string): "claude.ai" | "this computer" =>
  address === HOSTED_CALLBACK ? "claude.ai" : "this computer";

const UNNAMED = "An assistant";

/** The name is shown to people, so nothing in it may hide or reorder text. */
export function cleanName(name: unknown): string {
  const text =
    typeof name === "string"
      ? name.replace(/[\p{C}\p{Z}]+/gu, " ").trim().slice(0, 60).trim()
      : "";
  return text || UNNAMED;
}

/**
 * The name others read beside the person's: "Claude Code" for "Claude Code (devforge)",
 * where Claude Code adds what its owner called this server, and "Gemini CLI" for "Gemini
 * CLI MCP Client". Null when it gave no name.
 */
export const shortName = (name: string): string | null =>
  name === UNNAMED ? null : name.replace(/ \([^()]*\)$/, "").replace(/ MCP Client$/i, "");
