import assert from "node:assert/strict";
import test from "node:test";

import { buildApp } from "../app.js";
import { hasNullCharacter } from "./null-character.js";

test("finds a null character wherever it is", () => {
  assert.equal(hasNullCharacter({ a: ["b", { c: "d\0" }] }), true);
  assert.equal(hasNullCharacter(null, undefined, 1, "a", { b: ["\\u0000"] }), false);
  assert.equal(hasNullCharacter(Buffer.from([0])), false);

  let deep: unknown = "a\0";
  for (let depth = 0; depth < 100_000; depth += 1) deep = [deep];
  assert.equal(hasNullCharacter(deep), true);
});

test("a request with a null character is refused, not a fault of the server", async (t) => {
  const app = buildApp({ serverOptions: { logger: false } });
  t.after(() => app.close());
  for (const request of [
    { method: "POST" as const, url: "/api/workspaces", payload: { name: "a\0b" } },
    { method: "GET" as const, url: "/api/workspaces/a%00b" },
    { method: "GET" as const, url: "/api/workspaces/a/search?text=ab%00" },
  ]) {
    const response = await app.inject(request);
    assert.equal(response.statusCode, 400, request.url);
    assert.equal(response.json().message, "The text has a character that cannot be stored.");
  }
});
