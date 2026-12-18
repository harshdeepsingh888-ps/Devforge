import assert from "node:assert/strict";
import test from "node:test";

import { ApiError } from "../services/api-client.ts";
import { demoErrorMessage } from "../services/demo.ts";

test("the server's own demo refusals are shown as the server worded them", () => {
  const full = new ApiError(
    "The demo is full at the moment. Please try again later.",
    503,
    "DEMO_UNAVAILABLE",
  );
  const busy = new ApiError(
    "Lots of people are trying the demo right now. Please try again in a few minutes.",
    429,
    "DEMO_RATE_LIMITED",
  );

  assert.equal(demoErrorMessage(full), full.message);
  assert.equal(demoErrorMessage(busy), busy.message);
});

test("a switched-off demo (404) points the visitor at creating a workspace", () => {
  const message = demoErrorMessage(new ApiError("Route not found", 404, "NOT_FOUND"));

  assert.match(message, /switched off/i);
  assert.match(message, /create a workspace/i);
});

test("a per-address 429 and a 503 get plain advice, not the bare status line", () => {
  const perAddress = demoErrorMessage(
    new ApiError("The request could not be processed.", 429, "CLIENT_ERROR"),
  );
  const notReady = demoErrorMessage(
    new ApiError("The request could not be processed.", 503, "SERVICE_UNAVAILABLE"),
  );

  assert.match(perAddress, /try again in an hour/i);
  assert.doesNotMatch(perAddress, /could not be processed/i);
  assert.match(notReady, /try again in a moment/i);
});

test("an unreachable server (fetch rejects) says so", () => {
  assert.match(
    demoErrorMessage(new TypeError("Failed to fetch")),
    /could not be reached/i,
  );
});

test("any other failure still tells the visitor what to do next", () => {
  const message = demoErrorMessage(new ApiError("Boom", 500, "INTERNAL_ERROR"));

  assert.match(message, /try again/i);
  assert.doesNotMatch(message, /boom/i);
});
