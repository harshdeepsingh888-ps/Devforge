import assert from "node:assert/strict";
import test from "node:test";

import { setupItem } from "./item.test-support.js";

test("history says which fields changed, from what, to what", async (t) => {
  const { item, save, send, history, user, workspaceId, projectId } = await setupItem(t);
  const epic = (
    await send("POST", `/${workspaceId}/projects/${projectId}/work-items`, {
      type: "EPIC",
      title: "Payments",
    })
  ).body.data;

  await save({ title: "New title", priority: "URGENT", storyPoints: 5 });
  await save({ description: "New text" });
  await save({ parentId: epic.id });
  await save({ assigneeUserId: user.id });
  // The words are those of the day of the change.
  await send("PATCH", `/${workspaceId}/work-items/${epic.id}`, { title: "Renamed later" });

  const entries = await history();
  assert.deepEqual(
    entries.map(({ action }) => action),
    ["CREATED", "UPDATED", "UPDATED", "UPDATED", "UPDATED"],
  );
  const changes = entries.slice(1).map(({ metadataJson }) => JSON.parse(metadataJson!).changes);
  assert.deepEqual(changes, [
    [
      { field: "title", from: "First title", to: "New title" },
      { field: "priority", from: "MEDIUM", to: "URGENT" },
      { field: "storyPoints", from: null, to: 5 },
    ],
    [{ field: "description", from: "First text", isEmptyNow: false }],
    [{ field: "parent", from: null, to: `${epic.key} Payments` }],
    [{ field: "assignee" }],
  ]);

  const { fromAssignee, toAssignee } = entries.at(-1)!;
  assert.equal(fromAssignee, null);
  assert.deepEqual(toAssignee, { id: user.id, displayName: "Ada" });
  assert.equal(entries[0]!.metadataJson, null, item.key);
});

test("a save that changes nothing leaves no trace", async (t) => {
  const { item, save, history } = await setupItem(t);

  const same = await save({ title: "  First title ", description: "First text", priority: "MEDIUM" });
  assert.equal(same.status, 200);
  assert.equal(same.body.data.updatedAt, item.updatedAt);
  assert.equal((await save({})).status, 200);
  assert.equal((await history()).length, 1);

  // Only what differs is named.
  await save({ title: "First title", priority: "LOW" });
  assert.deepEqual(JSON.parse((await history()).at(-1)!.metadataJson!), {
    changes: [{ field: "priority", from: "MEDIUM", to: "LOW" }],
  });
});

test("a refused save is not in the history", async (t) => {
  const { save, history } = await setupItem(t);
  assert.equal((await save({ title: "Mine", seen: { title: "Older" } })).status, 409);
  assert.equal((await history()).length, 1);
});

test("points no estimate reaches are refused, not a server error", async (t) => {
  const { save } = await setupItem(t);
  for (const storyPoints of [1_001, 2_147_483_648, -1, 1.5]) {
    assert.equal((await save({ storyPoints })).status, 400, String(storyPoints));
  }
  assert.equal((await save({ storyPoints: 1_000 })).status, 200);
});
