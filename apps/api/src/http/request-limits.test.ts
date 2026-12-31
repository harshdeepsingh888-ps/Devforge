import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";

import { buildApp } from "../app.js";
import type { AccessKeyService } from "../modules/access-keys/access-key.service.js";
import { JwtAccessTokenService } from "../modules/auth/security/jwt.service.js";
import { buildDemoStack } from "../modules/demo/demo.test-support.js";
import {
  KnownAssistants,
  MAX_PER_ADDRESS,
  MAX_PER_PERSON,
  MAX_SIGNED_IN_PER_ADDRESS,
} from "./request-limits.js";

const OFFICE = "203.0.113.7";

const SECRET = "a-test-secret-that-is-long-enough-1234";

function tokens(secret = SECRET, expiresInSeconds = 600): JwtAccessTokenService {
  return new JwtAccessTokenService({ secret, issuer: "test", audience: "test", expiresInSeconds });
}

async function setup(t: TestContext) {
  const accessTokenService = tokens();
  const app = buildApp({ serverOptions: { logger: false }, accessTokenService });
  t.after(() => app.close());
  await app.ready();

  const bearer = async (userId: string, service = accessTokenService) =>
    `Bearer ${await service.issue({ userId, sessionId: "s" })}`;
  /** How many of these get through. */
  const passed = async (times: number, authorization?: string, remoteAddress = OFFICE, url = "/health") => {
    let count = 0;
    for (let index = 0; index < times; index += 1) {
      const { statusCode } = await app.inject({
        method: "GET",
        url,
        remoteAddress,
        ...(authorization && { headers: { authorization } }),
      });
      if (statusCode !== 429) count += 1;
    }
    return count;
  };
  return { app, bearer, passed };
}

test("people behind one address do not use up each other's requests", async (t) => {
  const { bearer, passed } = await setup(t);
  const [ada, bo] = [await bearer("ada"), await bearer("bo")];

  assert.equal(await passed(MAX_PER_PERSON + 5, ada), MAX_PER_PERSON);
  assert.equal(await passed(20, bo), 20);
  assert.equal(await passed(MAX_PER_ADDRESS + 5), MAX_PER_ADDRESS, "nor those of whoever is not signed in");
  assert.equal(await passed(5, bo), 5);
  assert.equal(await passed(1, ada, "198.51.100.1"), 0, "another address does not start her anew");
});

test("a made up token opens no count of its own", async (t) => {
  const { bearer, passed } = await setup(t);
  const forger = tokens("another-secret-that-is-long-enough-1234");

  let count = 0;
  for (let index = 0; index < MAX_PER_ADDRESS + 5; index += 1) {
    count += await passed(1, index % 2 ? await bearer(`user-${index}`, forger) : `Bearer nonsense-${index}`);
  }
  assert.equal(count, MAX_PER_ADDRESS);
});

test("a genuine token that has run out is counted by address", async (t) => {
  const { passed } = await setup(t);
  const old = `Bearer ${await tokens(SECRET, 1).issue({ userId: "ada", sessionId: "s" })}`;
  await new Promise((resolve) => setTimeout(resolve, 2_100));
  assert.equal(await passed(MAX_PER_ADDRESS + 5, old), MAX_PER_ADDRESS);
});

test("an assistant is counted for its person, apart from their browser and from others", async (t) => {
  const userOfKey: Record<string, string> = { "key-ada": "ada", "key-bo": "bo" };
  const accessTokenService = tokens();
  const app = buildApp({
    serverOptions: { logger: false },
    accessTokenService,
    // Only looking up a key is needed here; what it then may do is tested elsewhere.
    accessKeyService: {
      findHolder: async (key: string) =>
        userOfKey[key] ? { keyId: key, userId: userOfKey[key], workspaceId: "w" } : null,
    } as unknown as AccessKeyService,
  });
  t.after(() => app.close());
  await app.ready();
  const limitOf = async (token: string) => {
    const { headers } = await app.inject({
      method: "GET",
      url: "/mcp",
      remoteAddress: OFFICE,
      headers: { authorization: `Bearer ${token}` },
    });
    return [Number(headers["x-ratelimit-limit"]), Number(headers["x-ratelimit-remaining"])];
  };

  assert.deepEqual(await limitOf("key-ada"), [MAX_PER_ADDRESS, MAX_PER_ADDRESS - 1], "not known yet");
  assert.deepEqual(await limitOf("key-ada"), [MAX_PER_PERSON, MAX_PER_PERSON - 1]);
  assert.deepEqual(await limitOf("key-ada"), [MAX_PER_PERSON, MAX_PER_PERSON - 2]);
  assert.deepEqual(await limitOf("made-up"), [MAX_PER_ADDRESS, MAX_PER_ADDRESS - 2]);
  assert.deepEqual(await limitOf("made-up"), [MAX_PER_ADDRESS, MAX_PER_ADDRESS - 3], "never known");
  await limitOf("key-bo");
  assert.deepEqual(await limitOf("key-bo"), [MAX_PER_PERSON, MAX_PER_PERSON - 1]);

  const browser = await app.inject({
    method: "GET",
    url: "/health",
    remoteAddress: OFFICE,
    headers: { authorization: `Bearer ${await accessTokenService.issue({ userId: "ada", sessionId: "s" })}` },
  });
  assert.equal(Number(browser.headers["x-ratelimit-remaining"]), MAX_PER_PERSON - 1);

  delete userOfKey["key-ada"];
  assert.deepEqual(await limitOf("key-ada"), [MAX_PER_PERSON, MAX_PER_PERSON - 3], "found out here");
  assert.deepEqual(await limitOf("key-ada"), [MAX_PER_ADDRESS, MAX_PER_ADDRESS - 5]);
});

test("a known token is forgotten after a while, and there is room for so many only", () => {
  let now = 0;
  const known = new KnownAssistants(() => now);
  known.remember("a", "ada");
  now = 9 * 60_000;
  assert.equal(known.userOf("a"), "ada");
  now = 10 * 60_000;
  assert.equal(known.userOf("a"), null);

  known.remember("first", "ada");
  for (let index = 0; index < 1000; index += 1) known.remember(`token-${index}`, "bo");
  assert.deepEqual([known.userOf("first"), known.userOf("token-0")], [null, "bo"]);
});

test("many accounts from one address are limited together", async (t) => {
  const { app, bearer, passed } = await setup(t);
  let count = 0;
  for (let account = 0; account < 3; account += 1) count += await passed(MAX_PER_PERSON, await bearer(`a${account}`));
  assert.equal(count, MAX_SIGNED_IN_PER_ADDRESS);

  const refused = await app.inject({
    method: "GET",
    url: "/health",
    remoteAddress: OFFICE,
    headers: { authorization: await bearer("fresh") },
  });
  assert.deepEqual([refused.statusCode, refused.json().error], [429, "RATE_LIMIT_EXCEEDED"]);
  assert.ok(Number(refused.headers["retry-after"]) > 0);
  assert.equal(await passed(1, await bearer("fresh"), "198.51.100.1"), 1);
});

test("being signed in does not lift the limits on signing in and on demos", async (t) => {
  const { app } = buildDemoStack({ demoMaxPerAddressPerHour: 2 });
  t.after(() => app.close());
  const demo = (authorization?: string) =>
    app.inject({ method: "POST", url: "/api/demo/sessions", ...(authorization && { headers: { authorization } }) });

  const first = await demo();
  const authorization = `Bearer ${first.json().accessToken}`;
  assert.deepEqual([first.statusCode, (await demo(authorization)).statusCode], [201, 201]);
  assert.equal((await demo(authorization)).statusCode, 429);

  const limitOf = async (method: "GET" | "POST", url: string) =>
    Number(
      (await app.inject({ method, url, headers: { authorization }, ...(method === "POST" && { payload: {} }) }))
        .headers["x-ratelimit-limit"],
    );
  assert.equal(await limitOf("POST", "/api/auth/login"), MAX_PER_ADDRESS);
  assert.equal(await limitOf("GET", "/api/workspaces"), MAX_PER_PERSON);
});
