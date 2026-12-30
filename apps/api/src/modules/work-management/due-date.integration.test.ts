import assert from "node:assert/strict";
import { test } from "node:test";

import { setupItem } from "./item.test-support.js";

const lastChanges = (entries: { metadataJson?: string | null }[]) =>
  JSON.parse(entries.at(-1)!.metadataJson!).changes;

test("a due date comes back as the day that was sent, and can go again", async (t) => {
  const { workspaceId, projectId, item, save, send, history, user } = await setupItem(t);
  assert.equal(item.dueDate, null);

  // The first and last day of a year show a shift by a time zone at once.
  for (const day of ["2026-12-31", "2027-01-01", "2028-02-29"]) {
    const saved = await save({ dueDate: day });
    assert.equal(saved.status, 200);
    assert.equal(saved.body.data.dueDate, day);
    const read = await send("GET", `/${workspaceId}/work-items/${item.id}`);
    assert.equal(read.body.data.dueDate, day);
  }
  assert.deepEqual(lastChanges(await history()), [
    { field: "dueDate", from: "2027-01-01", to: "2028-02-29" },
  ]);

  await save({ assigneeUserId: user.id });
  const before = (await history()).length;
  await save({ dueDate: "2028-02-29" });
  assert.equal((await history()).length, before, "the same day again is no change");

  const mine = (await send("GET", `/${workspaceId}/my-work`)).body.data;
  assert.equal(mine.waiting[0].dueDate, "2028-02-29");
  const standing = (await send("GET", `/${workspaceId}/projects/${projectId}/standing`)).body.data;
  assert.equal(standing.next[0].dueDate, "2028-02-29");

  assert.equal((await save({ dueDate: null })).body.data.dueDate, null);
  assert.deepEqual(lastChanges(await history()), [
    { field: "dueDate", from: "2028-02-29", to: null },
  ]);
});

test("a due date can be given at the start, and through the project's own address", async (t) => {
  const { workspaceId, projectId, send } = await setupItem(t);
  const items = `/${workspaceId}/projects/${projectId}/work-items`;
  const made = await send("POST", items, { type: "BUG", title: "Late", dueDate: "2020-01-05" });
  assert.equal(made.status, 201);
  assert.equal(made.body.data.dueDate, "2020-01-05");

  const { id } = made.body.data;
  const moved = await send("PATCH", `${items}/${id}`, { dueDate: "2027-06-30" });
  assert.equal(moved.body.data.dueDate, "2027-06-30");
  const listed = (await send("GET", items)).body.data;
  assert.equal(listed.find((item: { id: string }) => item.id === id).dueDate, "2027-06-30");
});

test("what is not a day is refused, not a server error", async (t) => {
  const { workspaceId, projectId, save, read, send } = await setupItem(t);
  const wrong = [
    "2026-02-30", "2027-02-29", "2026-13-01", "0000-01-01", "0202-01-01", "2126-01-01",
    "2026-1-5", "2026-01-05T00:00:00Z", "tomorrow", "", 20260105,
  ];
  for (const dueDate of wrong) {
    const refused = await save({ dueDate });
    assert.equal(refused.status, 400, String(dueDate));
    const create = await send("POST", `/${workspaceId}/projects/${projectId}/work-items`, {
      type: "TASK",
      title: "Wrong day",
      dueDate,
    });
    assert.equal(create.status, 400, `created with ${dueDate}`);
  }
  assert.equal((await read()).dueDate, null);
});
