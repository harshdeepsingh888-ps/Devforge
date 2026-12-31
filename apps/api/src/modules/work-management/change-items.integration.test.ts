import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test, { type TestContext } from "node:test";

import type { FastifyInstance } from "fastify";

import { prisma } from "../../infrastructure/database/prisma.js";
import { setupItem } from "./item.test-support.js";
import type { WorkItem, WorkflowState } from "./work-management.types.js";

async function setup(t: TestContext) {
  const world = await setupItem(t);
  const { send, workspaceId, projectId, item: first } = world;
  const items = `/${workspaceId}/projects/${projectId}/work-items`;
  const add = async (title: string, more: object = {}): Promise<WorkItem> =>
    (await send("POST", items, { type: "TASK", title, ...more })).body.data;
  const change = async (itemIds: string[], what: object) => {
    const { status, body } = await send("POST", `${items}/change`, { itemIds, change: what });
    assert.equal(status, 200, JSON.stringify(body));
    return body.data as {
      changed: WorkItem[];
      unchangedCount: number;
      refused: { itemId: string; reason: string }[];
    };
  };
  const states = async () =>
    (await send("GET", `/${workspaceId}/workflows/${first.workflowId}`)).body.data
      .states as WorkflowState[];
  const stateId = async (name: string) => (await states()).find((state) => state.name === name)!.id;
  const read = (id: string) => prisma.workItem.findUniqueOrThrow({ where: { id } });
  const historyOf = (workItemId: string) =>
    prisma.workItemHistory.findMany({ where: { workItemId }, orderBy: { createdAt: "asc" } });
  return { ...world, first: first as WorkItem, items, add, change, stateId, read, historyOf };
}

async function register(app: FastifyInstance, t: TestContext, displayName: string): Promise<{ id: string }> {
  const { user } = (
    await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: {
        email: `change-${randomBytes(6).toString("hex")}@example.test`,
        password: randomBytes(9).toString("base64url"),
        displayName,
      },
    })
  ).json();
  t.after(() => prisma.user.deleteMany({ where: { id: user.id } }));
  return user;
}

test("several items go to a state step by step, each with its own history", async (t) => {
  const { first, add, change, stateId, read, historyOf } = await setup(t);
  const [done, inProgress] = [await stateId("Done"), await stateId("In Progress")];
  const others = await Promise.all(Array.from({ length: 7 }, (_, at) => add(`Item ${at}`)));
  const ids = [first, ...others].map(({ id }) => id);
  await change([ids[1]!], { targetStateId: done });

  const { changed, unchangedCount, refused } = await change([...ids, ids[0]!], { targetStateId: done });
  assert.deepEqual([changed.length, unchangedCount, refused], [7, 1, []]);
  for (const id of ids) {
    const item = await read(id);
    assert.equal(item.workflowStateId, done);
    assert.ok(item.completedAt);
    const moves = (await historyOf(id)).filter(({ action }) => action === "TRANSITIONED");
    assert.deepEqual(moves.map(({ toStateId }) => toStateId), [inProgress, done]);
  }
});

test("a viewer is given no work, and keeps what they had before they became one", async (t) => {
  const { app, send, workspaceId, items, first, add, change, save, read } = await setup(t);
  const vera = await register(app, t, "Vera");
  const members = `/${workspaceId}/members`;
  await send("POST", members, { userId: vera.id, role: "DEVELOPER" });
  assert.equal((await save({ assigneeUserId: vera.id })).status, 200);
  assert.equal((await send("PATCH", `${members}/${vera.id}`, { role: "VIEWER" })).status, 200);

  // The same person again is no news, so the rest of the change goes through.
  assert.equal((await save({ assigneeUserId: vera.id, priority: "HIGH" })).status, 200);
  assert.equal((await read(first.id)).assigneeUserId, vera.id);

  const second = await add("Second");
  const made = await send("POST", items, { type: "TASK", title: "Third", assigneeUserId: vera.id });
  const given = await send("PATCH", `/${workspaceId}/work-items/${second.id}`, { assigneeUserId: vera.id });
  for (const { status, body } of [made, given]) {
    assert.deepEqual([status, body.error], [400, "ASSIGNEE_CANNOT_EDIT"]);
  }
  const { changed, refused } = await change([second.id], { assigneeUserId: vera.id });
  assert.deepEqual([changed.length, refused.length], [0, 1]);
  assert.match(refused[0]!.reason, /viewer can only look/);
  assert.equal((await read(second.id)).assigneeUserId, null);
});

test("an item somebody took meanwhile is not taken from them, the others are given", async (t) => {
  const { app, send, workspaceId, items, user, first, add, save, read } = await setup(t);
  const nisha = await register(app, t, "Nisha");
  await send("POST", `/${workspaceId}/members`, { userId: nisha.id, role: "DEVELOPER" });
  const second = await add("Second");
  const give = async (assigneeUserId: string | null, seenAssignees?: object) =>
    (await send("POST", `${items}/change`, { itemIds: [first.id, second.id], change: { assigneeUserId }, seenAssignees })).body.data;

  await save({ assigneeUserId: nisha.id });
  const { changed, refused } = await give(user.id, { [first.id]: null, [second.id]: null });
  assert.deepEqual(changed.map(({ id }: WorkItem) => id), [second.id]);
  assert.deepEqual(refused.map(({ itemId }: { itemId: string }) => itemId), [first.id]);
  assert.match(refused[0].reason, /Somebody else took/);
  assert.equal((await read(first.id)).assigneeUserId, nisha.id);

  // Having seen her there, or without saying what was seen, it goes through.
  assert.equal((await give(user.id, { [first.id]: nisha.id })).refused.length, 0);
  assert.equal((await give(null)).changed.length, 2);
});

test("priority, assignee and due date change, and what is the same is left alone", async (t) => {
  const { user, first, add, change, historyOf } = await setup(t);
  const second = await add("Second", { priority: "HIGH" });
  const ids = [first.id, second.id];

  const priority = await change(ids, { priority: "HIGH" });
  assert.deepEqual([priority.changed.map(({ id }) => id), priority.unchangedCount], [[first.id], 1]);
  assert.equal((await historyOf(second.id)).length, 1);

  const mine = await change(ids, { assigneeUserId: user.id });
  assert.ok(mine.changed.every(({ assigneeUserId }) => assigneeUserId === user.id));
  assert.equal((await change(ids, { assigneeUserId: null })).changed.length, 2);
  assert.equal((await change(ids, { assigneeUserId: null })).unchangedCount, 2);

  const due = await change(ids, { dueDate: "2027-01-31" });
  assert.deepEqual(due.changed.map(({ dueDate }) => dueDate), ["2027-01-31", "2027-01-31"]);
  assert.equal((await change(ids, { dueDate: "2027-01-31" })).unchangedCount, 2);
  assert.equal((await change(ids, { dueDate: null })).changed.length, 2);

  const nobody = await change(ids, { assigneeUserId: "somebody-else" });
  assert.equal(nobody.refused.length, 2);
  assert.ok(nobody.refused.some(({ reason }) => reason.startsWith(`${first.key}: Assignee user`)));
});

test("won't do keeps the reason on each, and leaves finished work alone", async (t) => {
  const { first, add, change, stateId } = await setup(t);
  const second = await add("Second");
  const finished = await add("Finished");
  await change([finished.id], { targetStateId: await stateId("Done") });

  const ids = [first.id, second.id, finished.id];
  const { changed, refused } = await change(ids, { drop: { reason: "Older than a year" } });
  assert.equal(changed.length, 2);
  assert.deepEqual(refused, [{ itemId: finished.id, reason: `${finished.key} is done already.` }]);
  const comments = await prisma.comment.findMany({ where: { workItemId: { in: ids } } });
  assert.deepEqual(comments.map(({ content }) => content), ["Older than a year", "Older than a year"]);

  assert.equal((await change([first.id], { drop: {} })).unchangedCount, 1);
  // Taken up again, together, and then not after all.
  const again = await change([first.id, second.id], { targetStateId: await stateId("Backlog") });
  assert.equal(again.changed.length, 2);
  const dropped = await change([first.id, finished.id], { targetStateId: await stateId("Won't Do") });
  assert.deepEqual([dropped.changed.length, dropped.refused.length], [1, 1]);
});

test("one refusal stops no other, and it says why in words", async (t) => {
  const { first, add, change, stateId, workspaceId, projectId, send, read } = await setup(t);
  const inProgress = await stateId("In Progress");
  const elsewhere = (await send("POST", `/${workspaceId}/projects`, { name: "Other" })).body.data;
  const foreign = (
    await send("POST", `/${workspaceId}/projects/${elsewhere.id}/work-items`, { type: "TASK", title: "Not here" })
  ).body.data;
  const theirs = await setupItem(t);
  const second = await add("Second");

  const result = await change([foreign.id, theirs.item.id, "missing", first.id, second.id], {
    targetStateId: inProgress,
  });
  assert.equal(result.changed.length, 2);
  assert.deepEqual(
    result.refused.map(({ reason }) => reason),
    Array(3).fill("One item is not in this project any more."),
  );
  assert.notEqual((await read(foreign.id)).workflowStateId, inProgress);
  assert.equal((await theirs.read()).workflowStateId, theirs.item.workflowStateId);

  // Its owner took the way to Done out. The default one would get it back.
  await prisma.workflow.update({ where: { id: first.workflowId }, data: { isDefault: false } });
  await prisma.stateTransition.deleteMany({
    where: { workflowId: first.workflowId, fromStateId: inProgress },
  });
  const stuck = await change([first.id], { targetStateId: await stateId("Done") });
  assert.deepEqual(stuck.refused, [
    { itemId: first.id, reason: `${first.key} cannot go from In Progress to Done.` },
  ]);
  const unknown = await change([first.id], { targetStateId: "nowhere" });
  assert.equal(unknown.refused[0]!.reason, `${first.key} has no such state in its workflow.`);
});

test("a move that needs a higher role is not made for somebody below it", async (t) => {
  const { app, first, items, stateId, workspaceId, read } = await setup(t);
  const inProgress = await stateId("In Progress");
  const done = await stateId("Done");
  await prisma.stateTransition.updateMany({
    where: { fromStateId: inProgress, toStateId: done },
    data: { requiredRole: "ADMIN" },
  });
  const other = await setupItem(t);
  const as = async (role: "DEVELOPER" | "VIEWER") => {
    await prisma.workspaceMember.upsert({
      where: { workspaceId_userId: { workspaceId, userId: other.user.id } },
      create: { workspaceId, userId: other.user.id, role },
      update: { role },
    });
    const response = await app.inject({
      method: "POST",
      url: `/api/workspaces${items}/change`,
      headers: { authorization: `Bearer ${other.accessToken}` },
      payload: { itemIds: [first.id], change: { targetStateId: done } },
    });
    return { status: response.statusCode, body: response.json() };
  };

  const developer = await as("DEVELOPER");
  assert.equal(developer.status, 200);
  assert.equal(developer.body.data.refused[0].reason, `${first.key} cannot go from Backlog to Done.`);
  // Not left halfway either.
  assert.equal((await read(first.id)).workflowStateId, first.workflowStateId);
  assert.equal((await as("VIEWER")).status, 403);
});

test("a request has to name items and exactly one change", async (t) => {
  const { first, items, send } = await setup(t);
  const foreign = await setup(t);
  const elsewhere = await send(
    "POST",
    `/${first.workspaceId}/projects/${foreign.projectId}/work-items/change`,
    { itemIds: [foreign.first.id], change: { priority: "HIGH" } },
  );
  assert.equal(elsewhere.status, 404);
  assert.notEqual((await foreign.read(foreign.first.id)).priority, "HIGH");

  const status = async (itemIds: unknown, change: unknown) =>
    (await send("POST", `${items}/change`, { itemIds, change })).status;

  assert.equal(await status([], { priority: "HIGH" }), 400);
  assert.equal(await status(Array(51).fill(first.id), { priority: "HIGH" }), 400);
  assert.equal(await status([first.id], {}), 400);
  assert.equal(await status([first.id], { priority: "HIGH", dueDate: null }), 400);
  assert.equal(await status([first.id], { title: "New" }), 400);
  assert.equal(await status([first.id], { dueDate: "tomorrow" }), 400);
  assert.equal(await status([first.id], { priority: "SOON" }), 400);
});
