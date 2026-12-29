import assert from "node:assert/strict";
import test from "node:test";

import { layoutWord, wordPath } from "../components/forge/forge-glyphs.ts";
import {
  COPY_AT,
  HITS,
  INTRO_END,
  SETTLED_AT,
  forgeFrame,
  heroLayout,
} from "../components/forge/forge-timeline.ts";

const STEP = 1 / 120;
const film = Array.from({ length: Math.ceil((INTRO_END + 1) / STEP) }, (_, i) =>
  forgeFrame(i * STEP),
);

test("the hammer is down at every blow and raised before it", () => {
  for (const hit of HITS) {
    assert.ok(forgeFrame(hit - 1e-6).hammer < 0.001, `down at ${hit}`);
    assert.ok(forgeFrame(hit - 0.2).hammer > 0.5, `raised before ${hit}`);
  }
});

test("nothing jumps between two frames, except the light of a blow", () => {
  for (let i = 1; i < film.length; i++) {
    const a = film[i - 1]!;
    const b = film[i]!;
    for (const key of ["rise", "wordScale", "wordHeat", "pullBack", "light"] as const) {
      assert.ok(Math.abs(a[key] - b[key]) < 0.06, `${key} at ${(i * STEP).toFixed(3)}s`);
    }
    // The hammer is fast on purpose, but it still travels.
    assert.ok(Math.abs(a.hammer - b.hammer) < 0.15, `hammer at ${(i * STEP).toFixed(3)}s`);
  }
});

test("every value stays a finite number, also before the start and long after the end", () => {
  for (const frame of [...film, forgeFrame(-1), forgeFrame(10_000)]) {
    for (const value of [...Object.values(frame).flat()]) {
      assert.ok(Number.isFinite(value));
    }
  }
});

test("the word is hidden until the last blow, outgrows the page, then settles", () => {
  assert.equal(forgeFrame(HITS[2] - 0.01).rise, 0);
  assert.ok(Math.max(...film.map((frame) => frame.wordScale)) > 1.3);

  const end = forgeFrame(INTRO_END);
  assert.equal(end.rise, 1);
  assert.equal(end.pullBack, 1);
  assert.ok(Math.abs(end.wordScale - 1) < 1e-9);
  assert.equal(end.wordHeat, 0);
  assert.equal(end.barHeight, 0);
  assert.ok(end.hammer < 0.001);
});

test("the headline appears after the last blow and before the camera stops", () => {
  assert.ok(COPY_AT > HITS[2] && COPY_AT < SETTLED_AT);
});

test("the word fits every screen and leaves the lower half free", () => {
  for (const [width, height] of [
    [360, 640],
    [390, 844],
    [820, 1180],
    [1366, 650],
    [1920, 1080],
    [3440, 1440],
  ] as const) {
    const aspect = width / height;
    const layout = heroLayout(aspect);
    const word = layoutWord(layout.rows);
    const wordHeight = ((layout.wordWidth * word.height) / word.width) * aspect;

    assert.ok(layout.wordWidth < 1);
    assert.ok(layout.wordY - wordHeight / 2 > 0.05, `${width}x${height} top`);
    assert.ok(layout.wordY + wordHeight / 2 < 0.52, `${width}x${height} bottom`);
  }
});

test("letters never overlap and spell the name", () => {
  const word = layoutWord(["DEVFORGE"]);

  assert.equal(word.letters.map((l) => l.letter).join(""), "DEVFORGE");
  for (let i = 1; i < word.letters.length; i++) {
    const a = word.letters[i - 1]!;
    const b = word.letters[i]!;
    assert.ok(b.x - b.glyph.width / 2 > a.x + a.glyph.width / 2);
  }
  assert.ok(Math.abs(word.letters[0]!.x - word.letters[0]!.glyph.width / 2 + word.width / 2) < 1e-9);
});

test("the flat word has one outline per letter plus the holes of D, O and R", () => {
  assert.equal(wordPath(layoutWord(["DEVFORGE"])).match(/M/g)?.length, 11);
});
