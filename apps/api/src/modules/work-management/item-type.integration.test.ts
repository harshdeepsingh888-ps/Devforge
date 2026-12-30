import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";

import { prisma } from "../../infrastructure/database/prisma.js";
import type { ProjectStanding } from "../project-standing/project-standing.service.js";
import { setupItem } from "./item.test-support.js";
import { InMemoryWorkItemRepository } from "./repositories/memory/in-memory-work-item.repository.js";
import { PrismaWorkItemRepository } from "./repositories/prisma/prisma-work-item.repository.js";
import type { WorkItem, WorkItemType } from "./work-management.types.js";

async function setup(t: TestContext) {
  const world = await setupItem(t);
  const { send, workspaceId, projectId } = world;
  const add = async (type: WorkItemType, title: string, parentId?: string) => {
    const { status, body } = await send("POST", `/${workspaceId}/projects/${projectId}/work-items`, {
      type,
      title,
      ...(parentId && { parentId }),
    });
    assert.equal(status, 201, JSON.stringify(body));
    return body.data as WorkItem;
  };
  const change = (id: string, changes: object) =>
    send("PATCH", `/${workspaceId}/work-items/${id}`, changes);
  const stored = async (id: string) => {
    const { type, parentId } = await prisma.workItem.findUniqueOrThrow({ where: { id } });
    return { type, parentId };
  };
  const refused = async (id: string, changes: object, message: RegExp) => {
    const before = await stored(id);
    const { status, body } = await change(id, changes);
    assert.equal(status, 400, JSON.stringify(body));
    assert.match(body.message, message);
    assert.deepEqual(await stored(id), before);
  };
  return { ...world, add, change, stored, refused };
}

test("a task becomes a bug, keeps its key, and its history says so", async (t) => {
  const { item, save, read, history } = await setup(t);
  const { status, body } = await save({ type: "BUG" });
  assert.equal(status, 200);
  assert.equal(body.data.key, item.key);
  assert.equal((await read()).type, "BUG");
  await save({ type: "BUG" });

  const changes = (await history()).filter(({ action }) => action === "UPDATED");
  assert.deepEqual(changes.map(({ metadataJson }) => metadataJson), [
    '{"changes":[{"field":"type","from":"TASK","to":"BUG"}]}',
  ]);
  assert.equal((await save({ type: "STORY" })).status, 400);
});

test("the new type has to fit what the item belongs to, and both can change at once", async (t) => {
  const { item, add, change, stored, refused } = await setup(t);
  const epic = await add("EPIC", "Payments");
  const feature = await add("FEATURE", "Retry", epic.id);

  await refused(item.id, { type: "FEATURE" }, /must have an EPIC parent/);
  await refused(item.id, { type: "FEATURE", parentId: feature.id }, /must be an EPIC/);
  await refused(feature.id, { type: "EPIC" }, /EPIC cannot have a parent/);
  await refused(feature.id, { type: "TASK", parentId: item.id }, /must be an EPIC or a FEATURE/);

  assert.equal((await change(item.id, { type: "FEATURE", parentId: epic.id })).status, 200);
  assert.deepEqual(await stored(item.id), { type: "FEATURE", parentId: epic.id });
  assert.equal((await change(item.id, { type: "EPIC", parentId: null })).status, 200);
  assert.deepEqual(await stored(item.id), { type: "EPIC", parentId: null });
  // Under an epic a feature can become a task without moving.
  assert.equal((await change(feature.id, { type: "TASK" })).status, 200);
  assert.deepEqual(await stored(feature.id), { type: "TASK", parentId: epic.id });
});

test("what is in the item has to fit into the new type", async (t) => {
  const { add, change, refused } = await setup(t);
  const epic = await add("EPIC", "Payments");
  const other = await add("EPIC", "Accounts");
  const feature = await add("FEATURE", "Retry", epic.id);
  const task = await add("TASK", "Store it", feature.id);

  await refused(epic.id, { type: "FEATURE", parentId: other.id }, new RegExp(`${feature.key} is in ${epic.key}`));
  await refused(feature.id, { type: "BUG" }, new RegExp(`${task.key} is in ${feature.key}`));
  assert.equal((await change(feature.id, { type: "EPIC", parentId: null })).status, 200);
  assert.equal((await change(feature.id, { type: "FEATURE", parentId: other.id })).status, 200);
});

test("the count follows what is in an item, not its type", async (t) => {
  const { item, change, send, workspaceId, projectId } = await setup(t);
  const total = async () =>
    ((await send("GET", `/${workspaceId}/projects/${projectId}/standing`)).body.data as ProjectStanding)
      .counts.total;
  assert.equal(await total(), 1);
  await change(item.id, { type: "EPIC" });
  assert.equal(await total(), 1);
});

test("a change that was checked against an older type or parent is not stored", async (t) => {
  const { item, workspaceId, stored } = await setup(t);
  const inDatabase = new PrismaWorkItemRepository();
  const inMemory = new InMemoryWorkItemRepository();
  const copy = await inMemory.create({ ...item, projectKey: "SHO" });

  for (const [items, id] of [[inDatabase, item.id], [inMemory, copy.id]] as const) {
    const { type, parentId } = item;
    assert.equal(await items.update(workspaceId, id, { type: "BUG" }, { type: "EPIC", parentId }), null);
    assert.equal(await items.update(workspaceId, id, { type: "BUG" }, { type, parentId: "elsewhere" }), null);
    assert.equal((await items.update(workspaceId, id, { type: "BUG" }, { type, parentId }))?.type, "BUG");
  }
  assert.equal((await stored(item.id)).type, "BUG");
});
