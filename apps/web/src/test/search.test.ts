import assert from "node:assert/strict";
import { test } from "node:test";

import { markWords } from "../services/search.ts";

const marked = (text: string, search: string): string =>
  markWords(text, search).map((piece) => (piece.isMatch ? `[${piece.text}]` : piece.text)).join("");

test("search: the words stand out where they are, in any case", () => {
  assert.equal(marked("Safari loses the cart", "cart SAFARI"), "[Safari] loses the [cart]");
  assert.equal(marked("checkout check", "check checkout"), "[checkout] [check]");
  assert.equal(marked("कूपन दो बार", "दो"), "कूपन [दो] बार");
});

test("search: signs are only signs, and nothing is lost", () => {
  assert.equal(marked("50% (off) a+b", "(off) a+b 50%"), "[50%] [(off)] [a+b]");
  assert.equal(marked("Nothing here", ""), "Nothing here");
  assert.equal(marked("", "x"), "");
});
