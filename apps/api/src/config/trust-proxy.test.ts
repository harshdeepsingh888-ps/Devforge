import assert from "node:assert/strict";
import test from "node:test";

import { buildApp } from "../app.js";
import { parseTrustProxy, trustedProxies } from "./trust-proxy.js";

test("TRUST_PROXY unset, empty, 0 or false means no proxy", () => {
  for (const value of [undefined, "", "  ", "0", "false", "FALSE"]) {
    assert.equal(parseTrustProxy(value), false, `value: ${String(value)}`);
  }
});

test("TRUST_PROXY accepts a hop count", () => {
  assert.equal(parseTrustProxy("1"), 1);
  assert.equal(parseTrustProxy(" 2 "), 2);
  assert.equal(parseTrustProxy("10"), 10);
});

test("TRUST_PROXY refuses anything that would trust a client-controlled header", () => {
  for (const value of ["true", "yes", "-1", "1.5", "100", "loopback", "10.0.0.0/8", "1,2"]) {
    assert.throws(() => parseTrustProxy(value), /TRUST_PROXY/, `value: ${value}`);
  }
});

async function exhaustRateLimit(
  trustProxy: false | number,
  forwardedFor: (index: number) => string,
  remoteAddress = "127.0.0.1",
): Promise<number[]> {
  const app = buildApp({
    serverOptions: { logger: false, trustProxy: trustedProxies(trustProxy) },
  });
  await app.ready();

  const statuses: number[] = [];

  for (let index = 0; index < 101; index += 1) {
    const response = await app.inject({
      method: "GET",
      url: "/health",
      remoteAddress,
      headers: { "x-forwarded-for": forwardedFor(index) },
    });

    statuses.push(response.statusCode);
  }

  await app.close();

  return statuses;
}

test("with one trusted proxy, rotating the client-supplied part of X-Forwarded-For does not reset the rate limit", async () => {
  // The proxy appends the real client address on the right. Everything to the
  // left of it is attacker-controlled and must not choose the bucket.
  const statuses = await exhaustRateLimit(1, (index) => `10.9.${index}.1, 203.0.113.7`);

  assert.equal(statuses[99], 200);
  assert.equal(statuses[100], 429);
});

test("with one trusted proxy, different real clients get separate buckets", async () => {
  const statuses = await exhaustRateLimit(1, (index) => `203.0.113.${index + 1}`);

  assert.ok(statuses.every((status) => status === 200));
});

test("with no trusted proxy, X-Forwarded-For is ignored entirely", async () => {
  const statuses = await exhaustRateLimit(false, (index) => `198.51.100.${index + 1}`);

  assert.equal(statuses[100], 429);
});

test("someone who connects directly cannot pick a bucket with X-Forwarded-For", async () => {
  const statuses = await exhaustRateLimit(
    3,
    (index) => `198.51.100.${index + 1}, 172.71.0.10, 10.24.0.5`,
    "203.0.113.50",
  );

  assert.equal(statuses[100], 429);
});

test("the first proxy must be on the host's own network, later ones are counted", () => {
  const trust = trustedProxies(3);
  assert.ok(trust);

  for (const peer of ["127.0.0.1", "::ffff:127.0.0.1", "::1", "10.24.0.5", "172.31.0.1", "192.168.1.4", "fd00::1"]) {
    assert.equal(trust(peer, 0), true, peer);
  }
  for (const peer of ["203.0.113.50", "::ffff:203.0.113.50", "172.32.0.1", "2001:db8::1", "", "nonsense"]) {
    assert.equal(trust(peer, 0), false, peer);
  }

  assert.equal(trust("172.71.0.10", 2), true);
  assert.equal(trust("10.24.0.5", 3), false);
  assert.equal(trustedProxies(false), false);
});
