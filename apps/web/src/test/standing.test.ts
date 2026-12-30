import assert from "node:assert/strict";
import test from "node:test";

import { countNew, daysAgo, signature, splitByTrace } from "../services/standing.ts";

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
