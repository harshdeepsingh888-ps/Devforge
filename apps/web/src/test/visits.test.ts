import assert from "node:assert/strict";
import { test } from "node:test";

import { nextVisit } from "../services/visits.ts";

const at = (time: string): Date => new Date(`2026-12-${time}:00Z`);

test("visits: coming back tells when the visit before ended", () => {
  const first = nextVisit(null, at("01T10:00"));
  assert.equal(first.before, null);

  // Reloads and a second look stay in the same visit.
  const reloaded = nextVisit(first, at("01T10:30"));
  assert.equal(reloaded.before, null);

  const back = nextVisit(reloaded, at("13T09:00"));
  assert.equal(back.before, at("01T10:30").toISOString());
  assert.equal(nextVisit(back, at("13T12:00")).before, back.before);
});

test("visits: a clock that was set back does not start a new visit", () => {
  const known = { before: null, last: at("13T09:00").toISOString() };
  assert.equal(nextVisit(known, at("01T10:00")).before, null);
});
