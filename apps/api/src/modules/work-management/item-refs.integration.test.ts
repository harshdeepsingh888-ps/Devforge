import assert from "node:assert/strict";
import test from "node:test";

import { setupItem } from "./item.test-support.js";

test("keys in a text are told apart from what only looks like one", async (t) => {
  const mine = await setupItem(t);
  const theirs = await setupItem(t);
  const ask = (keys: string, workspaceId = mine.workspaceId) =>
    mine.send("GET", `/${workspaceId}/item-refs?keys=${encodeURIComponent(keys)}`);

  const { status, body } = await ask(`${mine.item.key},UTF-8,${mine.item.key.split("-")[0]}-999`);
  assert.equal(status, 200);
  assert.deepEqual(body.data, [
    {
      id: mine.item.id,
      key: mine.item.key,
      title: mine.item.title,
      projectId: mine.projectId,
    },
  ]);

  // The other workspace has the same key. Only the own item is found, and there is no way in.
  assert.equal(theirs.item.key, mine.item.key);
  assert.equal((await ask(theirs.item.key, theirs.workspaceId)).status, 404);

  const many = (count: number) => Array.from({ length: count }, (_, index) => `AB-${index + 1}`).join(",");
  assert.equal((await ask(many(50))).status, 200);
  for (const bad of ["", "sho-1", "SHO-1,", "SHO-1 OR 1=1", many(51)]) {
    assert.equal((await ask(bad)).status, 400, bad.slice(0, 20));
  }
});
