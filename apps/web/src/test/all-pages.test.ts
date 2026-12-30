import assert from "node:assert/strict";
import { test } from "node:test";

import { PAGE_SIZE, loadAllPages } from "../services/all-pages.ts";

const itemsOf = (count: number) => Array.from({ length: count }, (_, id) => ({ id: `${id}` }));

test("pages: every item arrives, in order, with no more requests than needed", async () => {
  for (const [count, requests] of [[0, 1], [21, 1], [PAGE_SIZE - 1, 1], [PAGE_SIZE, 2], [250, 3]] as const) {
    const all = itemsOf(count);
    const asked: number[] = [];
    const loaded = await loadAllPages(async (page) => {
      asked.push(page);
      return all.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
    });
    assert.deepEqual(loaded, all);
    assert.deepEqual(asked, Array.from({ length: requests }, (_, index) => index + 1));
  }
});

test("pages: an item that comes twice is kept once", async () => {
  const all = itemsOf(PAGE_SIZE + 5);
  const loaded = await loadAllPages(async (page) =>
    // Something was added after the first page, so the last of it comes again.
    page === 1 ? all.slice(0, PAGE_SIZE) : all.slice(PAGE_SIZE - 1),
  );
  assert.deepEqual(loaded, all);
});

test("pages: a page that fails is not taken for the end", async () => {
  await assert.rejects(
    loadAllPages(async (page) => {
      if (page === 2) throw new Error("offline");
      return itemsOf(PAGE_SIZE);
    }),
    /offline/,
  );
});
