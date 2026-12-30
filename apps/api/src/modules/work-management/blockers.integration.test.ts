import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";

import { prisma } from "../../infrastructure/database/prisma.js";
import { MAX_BLOCKERS } from "./blockers.js";
import { setupItem } from "./item.test-support.js";
import type { WorkItem } from "./work-management.types.js";

async function setup(t: TestContext) {
  const world = await setupItem(t);
  const { send, workspaceId, projectId, item: a } = world;
  const make = async (title: string, project = projectId): Promise<WorkItem> => {
    const url = `/${workspaceId}/projects/${project}/work-items`;
    return (await send("POST", url, { type: "TASK", title })).body.data;
  };
  const of = (item: WorkItem) => `/${workspaceId}/work-items/${item.id}`;
  return {
    ...world,
    a: a as WorkItem,
    make,
    block: (item: WorkItem, blocker: { id: string }) =>
      send("POST", `${of(item)}/blockers`, { blockerId: blocker.id }),
    unblock: (item: WorkItem, blocker: WorkItem) =>
      send("DELETE", `${of(item)}/blockers/${blocker.id}`),
    idsOf: async (item: WorkItem) =>
      (await send("GET", of(item))).body.data.blockerIds as string[],
    changesOf: async (item: WorkItem) =>
      (await send("GET", `${of(item)}/history`)).body.data
        .map(({ metadataJson }: { metadataJson: string | null }) => JSON.parse(metadataJson ?? "null"))
        .filter(Boolean)
        .flatMap(({ changes }: { changes: object[] }) => changes),
    pairs: () => prisma.workItemBlocker.count({ where: { workspaceId } }),
    move: async (item: WorkItem, ...names: string[]) => {
      const { states } = (await send("GET", `/${workspaceId}/workflows/${item.workflowId}`)).body.data;
      for (const name of names) {
        const { id } = states.find((state: { name: string }) => state.name === name);
        const moved = await send("POST", `${of(item)}/transition`, { targetStateId: id });
        assert.equal(moved.status, 200, name);
      }
    },
  };
}

test("an item can wait for others, and the history says so once", async (t) => {
  const { a, make, block, unblock, idsOf, changesOf, send, workspaceId, projectId } = await setup(t);
  const [b, c] = [await make("Endpoint"), await make("Design")];
  assert.deepEqual(a.blockerIds, []);

  const first = (await block(a, b)).body.data;
  assert.deepEqual(first.blockerIds, [b.id]);
  assert.ok(first.updatedAt > a.updatedAt, "the item counts as changed");
  assert.deepEqual((await block(a, c)).body.data.blockerIds, [b.id, c.id]);
  assert.equal((await block(a, b)).status, 200, "again changes nothing");
  assert.deepEqual(await idsOf(a), [b.id, c.id]);
  const listed = await send("GET", `/${workspaceId}/projects/${projectId}/work-items`);
  assert.deepEqual(
    listed.body.data.find(({ id }: WorkItem) => id === a.id).blockerIds,
    [b.id, c.id],
  );

  const { updatedAt } = (await block(a, b)).body.data;
  const less = (await unblock(a, b)).body.data;
  assert.deepEqual(less.blockerIds, [c.id]);
  assert.ok(less.updatedAt > updatedAt);
  assert.equal((await unblock(a, b)).status, 200);
  assert.deepEqual(await changesOf(a), [
    { field: "blockedBy", from: null, to: `${b.key} Endpoint` },
    { field: "blockedBy", from: null, to: `${c.key} Design` },
    { field: "blockedBy", from: `${b.key} Endpoint`, to: null },
  ]);
});

test("items cannot wait for each other, also not in a longer circle", async (t) => {
  const { a, make, block, idsOf } = await setup(t);
  const [b, c] = [await make("B"), await make("C")];
  assert.equal((await block(a, a)).status, 400);
  assert.equal((await block(a, b)).status, 200);
  assert.equal((await block(b, a)).status, 400);
  assert.equal((await block(b, c)).status, 200);
  const circle = await block(c, a);
  assert.equal(circle.status, 400);
  assert.match(circle.body.message, /wait for ever/);
  assert.deepEqual(await idsOf(c), []);
  // Two ways to the same item are no circle.
  assert.equal((await block(a, c)).status, 200);
});

test("of two opposite pairs at once only one is kept", async (t) => {
  const { make, block, pairs } = await setup(t);
  for (let round = 1; round <= 5; round += 1) {
    const [x, y] = [await make(`X${round}`), await make(`Y${round}`)];
    const answers = await Promise.all([block(x, y), block(y, x)]);
    assert.deepEqual(answers.map(({ status }) => status).sort(), [200, 400]);
    assert.equal(await pairs(), round);
  }
});

test("the same pair at once is one pair and one line in the history", async (t) => {
  const { a, make, block, pairs, changesOf } = await setup(t);
  const b = await make("B");
  const answers = await Promise.all([block(a, b), block(a, b), block(a, b)]);
  assert.deepEqual(answers.map(({ status }) => status), [200, 200, 200]);
  assert.equal(await pairs(), 1);
  assert.equal((await changesOf(a)).length, 1);
});

test("a blocker from elsewhere is refused and nothing is written", async (t) => {
  const { a, make, block, send, workspaceId, pairs } = await setup(t);
  const other = (await send("POST", `/${workspaceId}/projects`, { name: "Blog" })).body.data;
  const refused = await block(a, await make("In another project", other.id));
  assert.equal(refused.status, 400);
  assert.match(refused.body.message, /own project/);

  const { a: foreign } = await setup(t);
  assert.equal((await block(a, foreign)).status, 404);
  assert.equal((await block(foreign, a)).status, 404);
  assert.equal((await block(a, { id: "nothing" })).status, 404);
  assert.equal((await block(a, { id: "" })).status, 400);
  assert.equal(await pairs(), 0);
});

test("deleting either item takes the pair along and leaves the other readable", async (t) => {
  const { a, make, block, idsOf, changesOf, pairs, workspaceId } = await setup(t);
  const [b, c] = [await make("B"), await make("C")];
  await block(a, b);
  await block(c, a);
  await prisma.workItem.delete({ where: { id: b.id, workspaceId } });
  assert.deepEqual(await idsOf(a), []);
  assert.deepEqual(await changesOf(a), [{ field: "blockedBy", from: null, to: `${b.key} B` }]);
  await prisma.workItem.delete({ where: { id: a.id } });
  assert.deepEqual(await idsOf(c), []);
  assert.equal(await pairs(), 0);
});

test("only what is not finished blocks, and it stops nobody", async (t) => {
  const { a, make, block, move, send, save, workspaceId, projectId, user } = await setup(t);
  const [b, idea] = [await make("Endpoint"), await make("Maybe")];
  await save({ assigneeUserId: user.id });
  await send("PATCH", `/${workspaceId}/work-items/${idea.id}`, { isIdea: true });
  await block(a, b);
  await block(a, idea);
  const told = async () => {
    const mine = (await send("GET", `/${workspaceId}/my-work`)).body.data;
    const { doing, next } = (await send("GET", `/${workspaceId}/projects/${projectId}/standing`)).body.data;
    const find = (items: { id: string; blockedBy: string[] }[]) => items.find(({ id }) => id === a.id)?.blockedBy;
    return [find([...mine.doing, ...mine.waiting]), find([...doing, ...next])];
  };
  assert.deepEqual(await told(), [[b.key, idea.key], [b.key, idea.key]]);

  await move(b, "In Progress", "Done");
  assert.deepEqual(await told(), [[idea.key], [idea.key]], "an idea is not done either");
  await move(b, "In Progress");
  assert.deepEqual(await told(), [[b.key, idea.key], [b.key, idea.key]], "opened again");
  await move(a, "In Progress", "Done");
});

test("a viewer cannot say what blocks an item", async (t) => {
  const { a, make, block, unblock, idsOf, workspaceId, user } = await setup(t);
  const [b, c] = [await make("B"), await make("C")];
  await block(a, b);
  await prisma.workspaceMember.updateMany({
    where: { workspaceId, userId: user.id },
    data: { role: "VIEWER" },
  });
  assert.equal((await block(a, c)).status, 403);
  assert.equal((await unblock(a, b)).status, 403);
  assert.deepEqual(await idsOf(a), [b.id]);
});

test("an item waits for a limited number of others", async (t) => {
  const { a, make, block, idsOf } = await setup(t);
  for (let index = 0; index < MAX_BLOCKERS; index += 1) {
    assert.equal((await block(a, await make(`B${index}`))).status, 200);
  }
  assert.equal((await block(a, await make("One too many"))).status, 400);
  assert.equal((await idsOf(a)).length, MAX_BLOCKERS);
});
