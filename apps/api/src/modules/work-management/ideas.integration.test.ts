import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";

import { prisma } from "../../infrastructure/database/prisma.js";
import type { ProjectStanding } from "../project-standing/project-standing.service.js";
import { setupItem } from "./item.test-support.js";
import { InMemoryWorkItemRepository } from "./repositories/memory/in-memory-work-item.repository.js";
import { PrismaWorkItemRepository } from "./repositories/prisma/prisma-work-item.repository.js";
import type { WorkItem } from "./work-management.types.js";

async function setup(t: TestContext) {
  const world = await setupItem(t);
  const { send, workspaceId, projectId, item } = world;
  const states = await prisma.workflowState.findMany({ where: { workflowId: item.workflowId } });
  const add = (fields: object) =>
    send("POST", `/${workspaceId}/projects/${projectId}/work-items`, { type: "TASK", ...fields });
  const idea = async (fields: object = {}) => {
    const { status, body } = await add({ title: "Dark mode", isIdea: true, ...fields });
    assert.equal(status, 201, JSON.stringify(body));
    return body.data as WorkItem;
  };
  const save = (id: string, changes: object) =>
    send("PATCH", `/${workspaceId}/work-items/${id}`, changes);
  const move = (id: string, state: string) =>
    send("POST", `/${workspaceId}/work-items/${id}/transition`, {
      targetStateId: states.find(({ name }) => name === state)!.id,
    });
  const history = async (id: string) =>
    (await send("GET", `/${workspaceId}/work-items/${id}/history`)).body.data as {
      action: string;
      metadataJson: string | null;
    }[];
  const standing = async () =>
    (await send("GET", `/${workspaceId}/projects/${projectId}/standing`)).body.data as ProjectStanding;
  return { ...world, add, idea, save, move, history, standing };
}

test("an idea is listed on its own and counts nowhere until someone decides on it", async (t) => {
  const { item, idea, save, standing, history } = await setup(t);
  const epic = await idea({ type: "EPIC", title: "Payments" });
  await save(epic.id, { isIdea: false });
  const dark = await idea({ description: "Like the editor", priority: "URGENT", parentId: epic.id });
  assert.ok(dark.ideaSince);

  const before = await standing();
  // The epic holds nothing but an idea, so it still counts as one thing to do.
  assert.deepEqual(before.counts, { done: 0, doing: 0, waiting: 2, total: 2 });
  assert.deepEqual(before.next.map(({ key }) => key), [item.key, epic.key]);
  assert.deepEqual(before.groups, []);
  assert.equal(before.ideaCount, 1);
  assert.deepEqual(
    before.ideas.map(({ key, description, since }) => ({ key, description, since })),
    [{ key: dark.key, description: "Like the editor", since: dark.ideaSince }],
  );

  assert.equal((await save(dark.id, { isIdea: false })).body.data.ideaSince, null);
  const after = await standing();
  assert.equal(after.ideaCount, 0);
  assert.equal(after.next[0]!.key, dark.key);
  assert.deepEqual(after.groups, [{ key: epic.key, title: "Payments", done: 0, total: 1 }]);

  assert.deepEqual(
    (await history(dark.id)).map(({ action, metadataJson }) => [action, metadataJson]).sort(),
    [
      ["CREATED", '{"changes":[{"field":"idea","to":true}]}'],
      ["UPDATED", '{"changes":[{"field":"idea","to":false}]}'],
    ],
  );
});

test("any move makes an idea real work, also to the state it waits in", async (t) => {
  const { idea, move } = await setup(t);
  for (const state of ["In Progress", "Backlog"]) {
    const { id } = await idea();
    const moved = await move(id, state);
    assert.equal(moved.status, 200);
    assert.equal(moved.body.data.ideaSince, null);
  }
});

test("only what nobody has begun, with nothing in it, can become an idea", async (t) => {
  const { item, add, idea, save, move, standing } = await setup(t);
  const { data: epic } = (await add({ type: "EPIC", title: "Payments" })).body;
  await add({ title: "Card", parentId: epic.id });
  const refused = await save(epic.id, { isIdea: true });
  assert.equal(refused.status, 400);
  assert.equal(refused.body.error, "WORK_ITEM_CANNOT_BE_IDEA");
  assert.match(refused.body.message, /there are items in it/);

  assert.ok((await save(item.id, { isIdea: true })).body.data.ideaSince);
  await move(item.id, "In Progress");
  assert.match((await save(item.id, { isIdea: true })).body.message, /In Progress already/);
  assert.equal((await standing()).counts.doing, 1);

  // Nothing goes below an idea, or it would be counted without being shown.
  const { id: parentId } = await idea({ type: "EPIC", title: "Loyalty" });
  assert.equal((await add({ title: "Points", parentId })).status, 400);
  assert.equal((await save(item.id, { parentId })).status, 400);
});

test("saying it twice changes nothing and leaves no second entry", async (t) => {
  const { idea, save, history } = await setup(t);
  const { id, ideaSince } = await idea();
  assert.equal((await save(id, { isIdea: true })).body.data.ideaSince, ideaSince);
  assert.equal((await save(id, { title: "Darker mode" })).body.data.ideaSince, ideaSince);
  await Promise.all([save(id, { isIdea: false }), save(id, { isIdea: false })]);
  assert.equal((await save(id, { isIdea: false })).body.data.ideaSince, null);
  assert.ok((await history(id)).length <= 4);
});

test("an item someone started a moment ago is not put away as an idea", async (t) => {
  const { item, workspaceId } = await setup(t);
  const since = new Date().toISOString();
  const old = { workflowStateId: "the state it was in before" };
  assert.equal(
    await new PrismaWorkItemRepository().update(workspaceId, item.id, { ideaSince: since }, old),
    null,
  );
  assert.equal((await prisma.workItem.findUniqueOrThrow({ where: { id: item.id } })).ideaSince, null);
});

test("the store for tests keeps ideas like the real one", async () => {
  const items = new InMemoryWorkItemRepository();
  const ideaSince = new Date().toISOString();
  const { id } = await items.create({
    workspaceId: "w", projectId: "p", projectKey: "P", number: 1, type: "TASK",
    title: "Dark mode", workflowId: "f", workflowStateId: "s", reporterUserId: "u", ideaSince,
  });
  assert.equal((await items.findById("w", id))!.ideaSince, ideaSince);
  assert.equal((await items.update("w", id, { ideaSince: null }))!.ideaSince, null);
});
