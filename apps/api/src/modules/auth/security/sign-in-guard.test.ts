import assert from "node:assert/strict";
import test from "node:test";

import { networkOf, SignInGuard } from "./sign-in-guard.js";

const MINUTE = 60_000;

function guessing() {
  const clock = { now: 0 };
  const guard = new SignInGuard(() => clock.now);
  const wrong = (email: string, address = "203.0.113.1") => guard.start(email, address).isAllowed;
  const times = (count: number, one: (index: number) => boolean) =>
    Array.from({ length: count }, (_, index) => one(index)).filter(Boolean).length;
  return { clock, guard, wrong, times };
}

test("one address gets ten wrong passwords for one account, then has to wait", () => {
  const { clock, guard, wrong, times } = guessing();
  assert.equal(times(30, () => wrong("ada@example.com")), 10);
  // Another spelling of the same address is the same account.
  assert.equal(wrong(" ADA@Example.com "), false);
  // The owner, somewhere else, still gets in, and so does another account from here.
  assert.equal(wrong("ada@example.com", "198.51.100.9"), true);
  assert.equal(wrong("bob@example.com"), true);

  const refused = guard.start("ada@example.com", "203.0.113.1");
  assert.equal(!refused.isAllowed && refused.retryAfterSeconds, 15 * 60);
  clock.now = 15 * MINUTE;
  assert.equal(wrong("ada@example.com"), true);
});

test("a right password is not counted", () => {
  const { guard, wrong, times } = guessing();
  const signIn = () => {
    const attempt = guard.start("ada@example.com", "203.0.113.1");
    if (attempt.isAllowed) attempt.forget();
    return attempt.isAllowed;
  };
  assert.equal(times(200, signIn), 200);
  // It does not wipe out the wrong ones either: somebody else may be guessing.
  assert.equal(times(6, () => wrong("ada@example.com")), 6);
  signIn();
  assert.equal(times(30, () => wrong("ada@example.com")), 4);
});

test("one address cannot try a password on many accounts", () => {
  const { wrong, times } = guessing();
  assert.equal(times(200, (index) => wrong(`person${index}@example.com`)), 50);
});

test("many addresses together get a hundred tries an hour at one account", () => {
  const { clock, wrong, times } = guessing();
  const guess = (index: number) => wrong("ada@example.com", `10.${index >> 8}.${index & 255}.1`);
  assert.equal(times(500, guess), 100);
  clock.now = 59 * MINUTE;
  assert.equal(guess(501), false);
  clock.now = 60 * MINUTE;
  assert.equal(guess(502), true);
});

test("addresses one person can pick from count as one", () => {
  assert.equal(networkOf("2001:db8:1:2:aaaa::1"), networkOf("2001:0DB8:1:2::ffff"));
  assert.notEqual(networkOf("2001:db8:1:2::1"), networkOf("2001:db8:1:3::1"));
  assert.equal(networkOf("2001:db8::1"), "2001:db8:0:0");
  assert.equal(networkOf("::1"), "0:0:0:0");
  assert.equal(networkOf("::ffff:203.0.113.7"), "203.0.113.7");
});

test("a flood of made-up accounts does not grow the memory without end", () => {
  const { guard, wrong, times } = guessing();
  times(12_000, (index) => wrong(`x${index}@example.com`, `10.${index >> 8}.${index & 255}.1`));
  const { size } = (guard as unknown as { counters: Map<string, unknown> }).counters;
  assert.ok(size <= 10_000, String(size));
});
