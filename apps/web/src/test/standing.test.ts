import assert from "node:assert/strict";
import test from "node:test";

import { countNew, daysAgo, finishedAsText, firstOfLast, releaseAsText, signature, splitByTrace } from "../services/standing.ts";

test("standing: time away is counted in calendar days", () => {
  const now = new Date(2026, 11, 30, 9, 0);
  const at = (...parts: [number, number, number, number]) => new Date(...parts).toISOString();
  const cases: [string, string][] = [
    [at(2026, 11, 30, 8), "today"],
    [at(2026, 11, 30, 23), "today"],
    [at(2026, 11, 29, 23), "yesterday"],
    [at(2026, 11, 18, 12), "12 days ago"],
    [at(2026, 8, 30, 12), "3 months ago"],
    [at(2024, 5, 1, 12), "2 years ago"],
  ];
  for (const [iso, words] of cases) assert.equal(daysAgo(iso, now), words, iso);
  for (const nothing of [null, undefined, "", "soon"]) assert.equal(daysAgo(nothing, now), "");
});

test("standing: a release as text has its name, its day and its items", () => {
  const releasedAt = new Date(2026, 11, 31, 14).toISOString();
  const day = new Date(releasedAt).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  assert.equal(
    releaseAsText("Plant Waterer", { name: "v1.2", releasedAt, items: [{ title: "Pump stops" }, { title: "Quieter" }] }),
    `Plant Waterer v1.2, ${day}:\n- Pump stops\n- Quieter`,
  );
});

test("standing: what is from after the last visit is new", () => {
  const entries = ["2026-12-30T10:00:00Z", "2026-12-20T10:00:00Z", "2026-12-18T10:00:00Z"].map((at) => ({ at }));
  assert.equal(countNew(entries, "2026-12-18T10:00:00.000Z"), 2);
  assert.equal(countNew(entries, "2026-12-31T00:00:00Z"), 0);
});

test("standing: a note says when a tool wrote it", () => {
  const note = { text: "x", at: "2026-12-30T00:00:00Z", by: "Ada", byAssistant: false };
  assert.equal(signature(note), "Ada");
  assert.equal(signature({ ...note, byAssistant: true }), "Ada through an assistant");
  assert.equal(
    signature({ ...note, byAssistant: true, assistantName: "Claude Code" }),
    "Ada through Claude Code",
  );
  assert.equal(signature({ ...note, by: null }), "Someone");
});

test("standing: work nobody left a trace on is kept apart, in order", () => {
  const item = (id: string, hasNoTrace: boolean) => ({ id, hasNoTrace });
  const { traced, silent } = splitByTrace([item("a", false), item("b", true), item("c", false)]);
  assert.deepEqual([traced.map(({ id }) => id), silent.map(({ id }) => id)], [["a", "c"], ["b"]]);
});

test("standing: what got finished is told in days and without keys", () => {
  const now = new Date(2027, 0, 3, 9, 0);
  assert.deepEqual(firstOfLast(7, now), new Date(2026, 11, 28));
  assert.deepEqual(firstOfLast(1, now), new Date(2027, 0, 3));

  const day = (date: Date, year: boolean) =>
    date.toLocaleDateString(undefined, { day: "numeric", month: "short", ...(year && { year: "numeric" }) });
  assert.equal(
    finishedAsText("Shop", [{ title: "Print the bill" }, { title: "Round to rupees" }], firstOfLast(7, now), now),
    `Shop, finished from ${day(new Date(2026, 11, 28), true)} to ${day(now, true)}:\n- Print the bill\n- Round to rupees`,
  );
  assert.ok(finishedAsText("Shop", [], firstOfLast(2, now), now).startsWith(`Shop, finished from ${day(new Date(2027, 0, 2), false)} to `));
});
