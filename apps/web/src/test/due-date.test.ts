import assert from "node:assert/strict";
import { test } from "node:test";

import { describeDue, formatDay, isDueSoon, today } from "../services/due-date.ts";

test("due date: today is the reader's own day", () => {
  assert.equal(today(new Date(2027, 0, 5, 0, 1)), "2027-01-05");
  assert.equal(today(new Date(2027, 0, 5, 23, 59)), "2027-01-05");
});

test("due date: a day stays the same day west and east of Greenwich", () => {
  const zone = process.env.TZ;
  try {
    for (const TZ of ["Pacific/Honolulu", "UTC", "Asia/Kolkata", "Pacific/Kiritimati"]) {
      process.env.TZ = TZ;
      assert.match(formatDay("2027-01-31"), /31/, TZ);
      assert.match(formatDay("2027-03-01"), /\b1\b/, TZ);
    }
  } finally {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  }
  assert.equal(formatDay("soon"), "");
});

test("due date: soon is everything up to a week from the reader's day", () => {
  const now = new Date(2027, 11, 28, 23, 30);
  assert.deepEqual(
    ["2020-01-05", "2027-12-28", "2028-01-04", "2028-01-05"].map((day) => isDueSoon(day, now)),
    [true, true, true, false],
  );
});

test("due date: late, today and later are told apart in words", () => {
  const now = "2027-01-31";
  assert.deepEqual(describeDue(now, now), { label: "Due today", urgency: "today" });
  assert.equal(describeDue("2027-01-30", now).urgency, "late");
  assert.match(describeDue("2027-01-30", now).label, /^Overdue, /);
  assert.equal(describeDue("2027-02-01", now).urgency, "later");
  // Only another year is worth naming.
  assert.doesNotMatch(describeDue("2027-02-01", now).label, /2027/);
  assert.match(describeDue("2028-02-01", now).label, /2028/);
});
