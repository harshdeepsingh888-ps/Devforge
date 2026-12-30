/** What an assistant put in the address it opened, passed on to the server unread. */
export interface AuthorizationRequest {
  response_type: string;
  client_id: string;
  redirect_uri: string;
  code_challenge: string;
  code_challenge_method: string;
  state: string;
  resource: string;
}

const PARTS: (keyof AuthorizationRequest)[] = [
  "response_type",
  "client_id",
  "redirect_uri",
  "code_challenge",
  "code_challenge_method",
  "state",
  "resource",
];

/** Null when someone opened the page without an assistant. The server checks the rest. */
export function readAuthorizationRequest(search: string): AuthorizationRequest | null {
  const query = new URLSearchParams(search);
  if (!query.get("client_id")) return null;
  return Object.fromEntries(
    PARTS.map((part) => [part, query.get(part) ?? ""]),
  ) as unknown as AuthorizationRequest;
}
