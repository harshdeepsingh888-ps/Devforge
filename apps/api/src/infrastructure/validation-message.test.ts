import assert from "node:assert/strict";
import test from "node:test";

import Fastify from "fastify";

import { validationMessage } from "./validation-message.js";

/** What the real validator finds, turned into words. */
async function setup() {
  const app = Fastify({ ajv: { customOptions: { removeAdditional: false } } });
  app.setErrorHandler((error, _request, reply) =>
    reply.code(400).send({ message: validationMessage((error as { validation?: unknown }).validation) }),
  );
  app.post(
    "/",
    {
      schema: {
        body: {
          type: "object",
          required: ["title"],
          additionalProperties: false,
          properties: {
            title: { type: "string", minLength: 1, maxLength: 1200 },
            password: { type: "string", minLength: 10 },
            content: { type: "string", pattern: "\\S" },
            email: { type: "string", format: "email" },
            storyPoints: { type: "integer", minimum: 0, maximum: 1000 },
            priority: { type: "string", enum: ["LOW", "HIGH"] },
            labels: { type: "object", additionalProperties: { type: "integer" } },
            tags: { type: "array", items: { type: "string", maxLength: 5 } },
          },
        },
      },
    },
    async () => ({ message: "accepted" }),
  );
  return async (payload: object): Promise<string> =>
    (await app.inject({ method: "POST", url: "/", payload })).json().message;
}

test("a refusal names the field and the limit", async () => {
  const post = await setup();
  const title = "Fine";
  for (const [payload, message] of [
    [{}, "Title is missing."],
    [{ title: "" }, "Title must not be empty."],
    [{ title: "x".repeat(1201) }, "Title can have at most 1,200 characters."],
    [{ title, content: "  " }, "Content must not be empty."],
    [{ title, storyPoints: 1001 }, "Story points can be at most 1,000."],
    [{ title, storyPoints: -1 }, "Story points must be at least 0."],
    [{ title, storyPoints: "many" }, "Story points is not of the right kind."],
    [{ title, priority: "SOON" }, "Priority must be one of LOW, HIGH."],
    [{ title, email: "nobody" }, "Email is not valid."],
    [{ title, tags: ["short", "far too long"] }, "Tags can have at most 5 characters."],
    [{ title }, "accepted"],
  ] as const) {
    assert.equal(await post(payload), message);
  }
});

test("a refusal repeats nothing that was sent", async () => {
  const post = await setup();
  for (const payload of [
    { title: "Fine", password: "secret-9" },
    { title: "Fine", "secret-9": true },
    { title: "Fine", labels: { "secret-9": "x" } },
  ]) {
    assert.doesNotMatch(await post(payload), /secret/);
  }
});

test("anything unexpected gets the general answer", () => {
  for (const odd of [undefined, null, "no", [], [null], [{}], [{ keyword: "anyOf", instancePath: "/title" }]]) {
    assert.equal(validationMessage(odd), "Request validation failed.");
  }
});
