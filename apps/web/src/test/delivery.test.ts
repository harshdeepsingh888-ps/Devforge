import assert from "node:assert/strict";
import test from "node:test";

import { formatDuration, formatPace, positionIn } from "../services/delivery.ts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

test("@devforge/web: Delivery — durations use the unit people would say", () => {
  for (const [ms, text] of [
    [0, "under a minute"],
    [MINUTE, "1 min"],
    [45 * MINUTE, "45 min"],
    [59.8 * MINUTE, "1 hour"],
    [1.5 * HOUR, "1.5 hours"],
    [14 * HOUR, "14 hours"],
    [47 * HOUR, "47 hours"],
    [48 * HOUR, "2 days"],
    [60 * HOUR, "2.5 days"],
    [30 * 24 * HOUR, "30 days"],
  ] as const) {
    assert.equal(formatDuration(ms), text);
  }
});

test("@devforge/web: Delivery — the pace is a gap in days, or a count a day, and one release has none", () => {
  assert.equal(formatPace(1, 30), null);
  assert.equal(formatPace(2, 30), "one every 15 days");
  assert.equal(formatPace(2, 7), "one every 3.5 days");
  assert.equal(formatPace(30, 30), "about one a day");
  assert.equal(formatPace(90, 30), "3 a day");
});

test("@devforge/web: Delivery — a release is placed inside its period", () => {
  const from = "2026-12-01T00:00:00Z";
  const to = "2026-12-11T00:00:00Z";
  assert.equal(positionIn("2026-12-06T00:00:00Z", from, to), 50);
  assert.equal(positionIn("2026-11-01T00:00:00Z", from, to), 0);
  assert.equal(positionIn("2027-01-01T00:00:00Z", from, to), 100);
  assert.equal(positionIn("not a date", from, to), 0);
});
