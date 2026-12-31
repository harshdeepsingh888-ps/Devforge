import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test, { type TestContext } from "node:test";

import { prisma } from "../../infrastructure/database/prisma.js";
import type { ProjectStanding } from "../project-standing/project-standing.service.js";
import { setupItem } from "./item.test-support.js";
import { InMemoryWorkItemRepository } from "./repositories/memory/in-memory-work-item.repository.js";
import type { MyWork } from "./services/my-work.service.js";
import type { WorkItem } from "./work-management.types.js";

async function setup(t: TestContext) {
  const world = await setupItem(t);
  const { send, workspaceId, projectId, item, user } = world;
  const states = await prisma.workflowState.findMany({ where: { workflowId: item.workflowId } });
  const add = async (fields: object) => {
    const { status, body } = await send("POST", `/${workspaceId}/projects/${projectId}/work-items`, {
      type: "TASK",
      assigneeUserId: user.id,
      ...fields,
    });
    assert.equal(status, 201, JSON.stringify(body));
    return body.data as WorkItem;
  };
  const save = (id: string, changes: object) =>
    send("PATCH", `/${workspaceId}/work-items/${id}`, changes);
  const move = async (id: string, state: string) => {
    const { status, body } = await send("POST", `/${workspaceId}/work-items/${id}/transition`, {
      targetStateId: states.find(({ name }) => name === state)!.id,
    });
    assert.equal(status, 200, JSON.stringify(body));
    return body.data as WorkItem;
  };
  const next = async () =>
    ((await send("GET", `/${workspaceId}/projects/${projectId}/standing`)).body.data as ProjectStanding).next;
  return { ...world, add, save, move, next };
}

test("what was chosen to be done next stands first, the last choice on top", async (t) => {
  const { add, save, next, send, workspaceId } = await setup(t);
  for (let i = 1; i <= 11; i += 1) await add({ title: `Urgent ${i}`, priority: "URGENT" });
  const low = await add({ title: "Tidy up", priority: "LOW" });
  const other = await add({ title: "Write the guide", priority: "LOW" });
  assert.ok(!(await next()).some(({ id, isNext }) => id === low.id || isNext));

  const { status, body } = await save(low.id, { isNext: true });
  assert.equal(status, 200);
  assert.ok(body.data.nextSince);
  assert.deepEqual((await next()).slice(0, 2).map(({ key, isNext }) => [key, isNext])[0], [low.key, true]);
  assert.equal((await next())[1]!.isNext, false);

  await save(other.id, { isNext: true });
  // Said again, it changes nothing.
  assert.equal((await save(low.id, { isNext: true })).body.data.nextSince, body.data.nextSince);
  assert.deepEqual((await next()).slice(0, 2).map(({ key }) => key), [other.key, low.key]);
  const mine = (await send("GET", `/${workspaceId}/my-work`)).body.data as MyWork;
  assert.deepEqual(mine.waiting.slice(0, 3).map(({ isNext }) => isNext), [true, true, false]);
  assert.equal(mine.waiting[0]!.key, other.key);

  assert.equal((await save(other.id, { isNext: false })).body.data.nextSince, null);
  assert.equal((await next())[0]!.key, low.key);
  const history = (await send("GET", `/${workspaceId}/work-items/${other.id}/history`)).body.data as {
    action: string;
    metadataJson: string | null;
  }[];
  assert.deepEqual(
    history.filter(({ action }) => action === "UPDATED").map(({ metadataJson }) => metadataJson).sort(),
    ['{"changes":[{"field":"next","to":false}]}', '{"changes":[{"field":"next","to":true}]}'],
  );
});

test("it ends when the item is begun, dropped or put with the ideas", async (t) => {
  const { add, save, move, send, workspaceId } = await setup(t);
  const chosen = async () => {
    const { id } = await add({ title: "Chosen" });
    assert.equal((await save(id, { isNext: true })).status, 200);
    return id;
  };
  const begun = await chosen();
  assert.equal((await move(begun, "In Progress")).nextSince, null);
  assert.equal((await move(begun, "Backlog")).nextSince, null, "also when it is taken back");

  const dropped = await chosen();
  const { status, body } = await send("POST", `/${workspaceId}/work-items/${dropped}/drop`, {});
  assert.equal(status, 200);
  assert.equal(body.data.nextSince, null);

  const idea = await chosen();
  assert.equal((await save(idea, { isIdea: true })).body.data.nextSince, null);
  assert.equal((await save(idea, { isIdea: false })).body.data.nextSince, null);
});

test("only work nobody has begun can be next", async (t) => {
  const { add, save, move } = await setup(t);
  const refused = async (id: string, why: RegExp, changes: object = { isNext: true }) => {
    const { status, body } = await save(id, changes);
    assert.equal(status, 400);
    assert.match(body.message, why);
  };
  const begun = await add({ title: "Begun" });
  await move(begun.id, "In Progress");
  await refused(begun.id, /in In Progress already/);
  const idea = await add({ title: "Idea", isIdea: true });
  await refused(idea.id, /only an idea/);
  assert.ok((await save(idea.id, { isIdea: false, isNext: true })).body.data.nextSince);
  await refused(idea.id, /only an idea/, { isIdea: true, isNext: true, title: "x" });

  const epic = await add({ title: "Epic", type: "EPIC" });
  await add({ title: "Inside, an idea", parentId: epic.id, isIdea: true });
  assert.equal((await save(epic.id, { isNext: true })).status, 200);
  await save(epic.id, { isNext: false });
  await add({ title: "Inside", parentId: epic.id });
  await refused(epic.id, /Choose one of those/);
});

test("somebody who can only read cannot choose", async (t) => {
  const { app, item, workspaceId } = await setup(t);
  const { user, accessToken } = (
    await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: {
        email: `next-${randomBytes(6).toString("hex")}@example.test`,
        password: randomBytes(9).toString("base64url"),
        displayName: "Reader",
      },
    })
  ).json();
  t.after(() => prisma.user.deleteMany({ where: { id: user.id } }));
  await prisma.workspaceMember.create({ data: { workspaceId, userId: user.id, role: "VIEWER" } });
  const { statusCode } = await app.inject({
    method: "PATCH",
    url: `/api/workspaces/${workspaceId}/work-items/${item.id}`,
    payload: { isNext: true },
    headers: { authorization: `Bearer ${accessToken}` },
  });
  assert.equal(statusCode, 403);
});

test("the in-memory version keeps it too", async () => {
  const items = new InMemoryWorkItemRepository();
  const { id, nextSince } = await items.create({
    workspaceId: "w",
    projectId: "p",
    projectKey: "P",
    number: 1,
    type: "TASK",
    title: "One",
    workflowId: "f",
    reporterUserId: "u",
  });
  assert.equal(nextSince, null);
  const at = new Date().toISOString();
  assert.equal((await items.update("w", id, { nextSince: at }))!.nextSince, at);
  assert.equal((await items.update("w", id, { title: "Two" }))!.nextSince, at);
});
