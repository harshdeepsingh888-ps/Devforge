import assert from "node:assert/strict";
import { test } from "node:test";

import { hasMarks, isOnlyTicks, readBlocks, setTick, withoutMarks, type Run } from "../services/formatted-text.ts";

const runs = (list: Run[]): string =>
  list
    .map((run) =>
      run.kind === "plain" ? run.text : run.kind === "code" ? `<${run.text}>` : `{${runs(run.runs)}}`,
    )
    .join("");

/** One line for each block, so that a whole text can be compared at a glance. */
const outline = (text: string): string[] =>
  readBlocks(text).flatMap((block) => {
    if (block.kind === "code") return [`code: ${block.text}`];
    if (block.kind !== "list") return [`${block.kind}: ${runs(block.runs)}`];
    return block.entries.map(({ depth, number, isDone, runs: inside }) => {
      const tick = isDone === null ? "" : isDone ? "[x] " : "[ ] ";
      return `${"  ".repeat(depth)}${number ?? "-"} ${tick}${runs(inside)}`;
    });
  });

test("formatted text: a text without marks stays exactly as it was", () => {
  for (const text of [
    "One line",
    "\n\nTwo lines\n\n\nwith space around   \n",
    "snake_case_name, *.ts and 2 * 3 * 4, a ** b ** c",
    "-5 degrees, #1 problem, 3.14, 2026. The year",
    "[text](https://a.dev) ![x](y) > quote | table |",
    "[ ] no list, `not closed, **not closed",
    "https://a.dev/**/b/**/c",
    `<img src=x onerror="alert(1)"> <script>alert(1)</script> &lt;b&gt;`,
  ]) {
    assert.deepEqual(readBlocks(text), [{ kind: "text", runs: [{ kind: "plain", text }] }]);
  }
  assert.deepEqual(readBlocks("- "), [{ kind: "text", runs: [{ kind: "plain", text: "- " }] }]);
});

test("formatted text: bold and code inside a line", () => {
  assert.deepEqual(outline("Run `npm test` in **the API**, **not `web` **now"), [
    "text: Run <npm test> in {the API}, **not <web> **now",
  ]);
  assert.deepEqual(outline("**run `npm test` first**"), ["text: {run <npm test> first}"]);
  assert.deepEqual(outline("`**not bold**` and **one\nline**"), [
    "text: <**not bold**> and **one\nline**",
  ]);
});

test("formatted text: lists, numbers, checklists and what is below them", () => {
  assert.deepEqual(
    outline(
      [
        "## To do",
        "Before:",
        "- [ ] write **it**",
        "- [x] read it",
        "  in one go",
        "",
        "- plain",
        "  1. first",
        "\t- deeper",
        "  2) second",
        "* back",
        "",
        "After",
      ].join("\n"),
    ),
    [
      "heading: To do",
      "text: Before:",
      "- [ ] write {it}",
      "- [x] read it\nin one go",
      "- plain",
      "  1. first",
      "    - deeper",
      "  2) second",
      "- back",
      "text: After",
    ],
  );
  assert.deepEqual(outline("- [] a\r\n- [y] b\r\n- [X] c"), ["- [] a", "- [y] b", "- [x] c"]);
});

test("formatted text: code keeps its lines and marks, also when it is never closed", () => {
  assert.deepEqual(outline("See\n\n```ts\n- [ ] a\n\n  **b** SHO-1\n```\nend"), [
    "text: See",
    "code: - [ ] a\n\n  **b** SHO-1",
    "text: end",
  ]);
  assert.deepEqual(outline("````\n```\n````"), ["code: ```"]);
  assert.deepEqual(outline("```\nopen"), ["code: open"]);
});

test("formatted text: a tick changes one sign, and only of a box that is shown", () => {
  const text = "Do\r\n- [ ] a\r\n\n```\n- [ ] code\n```\n  1.  [x] b [ ]\n- [X] c";
  const ticks = readBlocks(text).flatMap((block) =>
    block.kind === "list" ? block.entries.map(({ tickAt, isDone }) => ({ at: tickAt!, isDone: !isDone })) : [],
  );
  assert.equal(ticks.length, 3);
  const changed = ticks.reduce((now, { at, isDone }) => setTick(now, at, isDone), text);
  assert.equal(changed, "Do\r\n- [x] a\r\n\n```\n- [ ] code\n```\n  1.  [ ] b [ ]\n- [ ] c");

  assert.equal(isOnlyTicks(text, changed), true);
  assert.equal(isOnlyTicks(text, text), false);
  assert.equal(isOnlyTicks(text, `${changed}!`), false);
  assert.equal(isOnlyTicks("a [ ] b", "a [x] b"), false);
  assert.deepEqual(["- [ ] a", "**a**", "a\nb SHO-1", ""].map(hasMarks), [true, true, false, false]);
});

test("formatted text: the words alone, for a short preview", () => {
  assert.equal(
    withoutMarks("## Today\n\nLogin **works** in `auth.ts`.\n\n\n- [ ] logout\n1. test\n```\nnpm test\n```\n"),
    "Today\nLogin works in auth.ts.\n• logout\n1. test\nnpm test",
  );
  assert.equal(withoutMarks("2 * 3 * 4"), "2 * 3 * 4");
  // A text that was cut in the middle of a mark.
  assert.equal(withoutMarks("Next: **the la…"), "Next: **the la…");
});

test("formatted text: long texts take no time", () => {
  for (const part of ["**a ", "`a", "- ", "  - x\n", "** ", "*", "\n", "- [ ] ", "```\n", "# ", " \t"]) {
    const start = performance.now();
    readBlocks(part.repeat(4_000));
    assert.ok(performance.now() - start < 500, JSON.stringify(part));
  }
});
