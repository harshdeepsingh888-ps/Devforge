import assert from "node:assert/strict";
import { test } from "node:test";

import { keysIn, splitText } from "../services/text-links.ts";

const shown = (text: string): string =>
  splitText(text)
    .map((piece) => (piece.kind === "text" ? piece.text : `[${piece.text}]`))
    .join("");

test("text links: web addresses without the sentence around them", () => {
  assert.equal(shown("See https://a.dev/x?y=1#z."), "See [https://a.dev/x?y=1#z].");
  assert.equal(shown("(https://a.dev/b)"), "([https://a.dev/b])");
  assert.equal(shown("https://a.dev/wiki/Forge_(tool), too"), "[https://a.dev/wiki/Forge_(tool)], too");
  assert.equal(shown("one http://localhost:3000/\ntwo"), "one [http://localhost:3000/]\ntwo");
});

test("text links: nothing but a web address becomes one", () => {
  for (const text of [
    "javascript:alert(1)",
    "data:text/html,<b>x</b>",
    "file:///C:/x",
    "https://",
    "http://.",
    "<a href='x'>y</a>",
    "",
  ]) {
    assert.equal(shown(text), text);
  }
  // The address is shown as it is, so nobody is led elsewhere than what they read.
  for (const piece of splitText('https://a.dev/"onclick="x <img src=x> https://b.dev/%22')) {
    if (piece.kind === "url") assert.match(piece.href, /^https:\/\/[ab]\.dev\//);
  }
});

test("text links: keys of items, but not parts of words, paths or addresses", () => {
  assert.equal(shown("Blocked by SHO-12, see CR2-3."), "Blocked by [SHO-12], see [CR2-3].");
  assert.equal(shown("(SHO-1)"), "([SHO-1])");
  assert.equal(shown("SHO-1,SHO-2 SHO-3\nSHO-4😀SHO-5"), "[SHO-1],[SHO-2] [SHO-3]\n[SHO-4]😀[SHO-5]");
  for (const text of ["sho-12", "XSHO-12-3", "a/SHO-1", "SHO-0", "SHO-", "ÄSHO-1", "SHO-1a"]) {
    assert.equal(shown(text), text);
  }
  assert.equal(shown("https://a.dev/SHO-1"), "[https://a.dev/SHO-1]");
  assert.deepEqual(keysIn("SHO-1, SHO-2 and SHO-1 https://a.dev/SHO-3"), ["SHO-1", "SHO-2"]);
});

test("text links: no character is lost, and long texts take no time", () => {
  const text = `${"(".repeat(3_000)} https://a.dev/${")".repeat(3_000)} ${"A".repeat(4_000)}-1 end`;
  const start = performance.now();
  assert.equal(splitText(text).map((piece) => piece.text).join(""), text);
  assert.ok(performance.now() - start < 500);
});
