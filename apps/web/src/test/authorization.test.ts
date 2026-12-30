import assert from "node:assert/strict";
import { test } from "node:test";

import { readAuthorizationRequest } from "../services/authorization.ts";

test("@devforge/web: Authorization — reads what the server needs, and only that", () => {
  assert.deepEqual(
    readAuthorizationRequest(
      "?response_type=code&client_id=a.b&redirect_uri=http%3A%2F%2Flocalhost%3A1%2Fcallback&code_challenge=c&code_challenge_method=S256&state=x%2By&scope=all",
    ),
    {
      response_type: "code",
      client_id: "a.b",
      redirect_uri: "http://localhost:1/callback",
      code_challenge: "c",
      code_challenge_method: "S256",
      state: "x+y",
      resource: "",
    },
  );
});

test("@devforge/web: Authorization — a bare address asks for nothing", () => {
  assert.equal(readAuthorizationRequest(""), null);
  assert.equal(readAuthorizationRequest("?state=1"), null);
});
