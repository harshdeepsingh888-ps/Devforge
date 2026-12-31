import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";

import { prisma } from "../../infrastructure/database/prisma.js";
import { setupItem } from "./item.test-support.js";
import { InMemoryWorkflowRepository } from "./repositories/memory/in-memory-workflow.repository.js";
import type { StateTransition, WorkflowState } from "./work-management.types.js";

const shape = (states: readonly WorkflowState[], transitions: readonly StateTransition[]) => {
  const nameOf = (id: string) => states.find((state) => state.id === id)!.name;
  return {
    states: [...states].sort((a, b) => a.position - b.position).map(({ name, category }) => `${name} ${category}`),
    drops: transitions
      .map(({ fromStateId, toStateId }) => `${nameOf(fromStateId)} > ${nameOf(toStateId)}`)
      .filter((move) => move.includes("Won't Do"))
      .sort(),
  };
};

test("nobody will do it: off the counts, with the reason, and it can come back", async (t) => {
  const { send, workspaceId, projectId, item } = await setupItem(t);
  const get = async (path: string) => (await send("GET", `/${workspaceId}${path}`)).body.data;
  const drop = (id: string, body: object = {}) =>
    send("POST", `/${workspaceId}/work-items/${id}/drop`, body);
  const add = async (title: string, fields: object = {}) =>
    (await send("POST", `/${workspaceId}/projects/${projectId}/work-items`, { type: "TASK", title, ...fields })).body.data;
  const other = await add("Other");
  const idea = await add("Idea", { isIdea: true });
  const counts = async () => (await get(`/projects/${projectId}/standing`)).counts;
  assert.deepEqual(await counts(), { done: 0, doing: 0, waiting: 2, total: 2 });

  // What waited for the person no longer does.
  const today = new Date().toISOString().slice(0, 10);
  const late = await add("Late", { dueDate: today });
  const waits = async () => (await get("/waiting")).dated.map(({ id }: { id: string }) => id);
  assert.deepEqual(await waits(), [late.id]);

  // Done already: refused, and the workflow stays as it was.
  const plain = (await get(`/workflows/${item.workflowId}`)).states;
  const named = (name: string) => plain.find((one: WorkflowState) => one.name === name).id;
  const finished = await add("Finished");
  for (const name of ["In Progress", "Done"]) {
    await send("POST", `/${workspaceId}/work-items/${finished.id}/transition`, { targetStateId: named(name) });
  }
  assert.equal((await drop(finished.id)).status, 409);
  assert.equal(await prisma.workflowState.count({ where: { workflowId: item.workflowId } }), 3);
  await prisma.workItem.delete({ where: { id: finished.id } });

  // Several at once still make one state.
  const answers = await Promise.all([
    drop(late.id),
    drop(item.id, { reason: "The shop closed." }),
    drop(other.id),
    drop(idea.id, { reason: "Too dear." }),
  ]);
  assert.deepEqual(answers.map(({ status }) => status), [200, 200, 200, 200]);
  assert.deepEqual(await waits(), []);
  assert.equal(new Set(answers.map(({ body }) => body.data.workflowStateId)).size, 1);
  assert.equal(answers[3]!.body.data.ideaSince, null);
  assert.deepEqual(await counts(), { done: 0, doing: 0, waiting: 0, total: 0 });

  const details = await get(`/workflows/${item.workflowId}`);
  assert.deepEqual(shape(details.states, details.transitions), {
    states: ["Backlog BACKLOG", "In Progress STARTED", "Done COMPLETED", "Won't Do CANCELED"],
    drops: ["Backlog > Won't Do", "In Progress > Won't Do", "Won't Do > Backlog"],
  });
  assert.deepEqual(
    (await get(`/work-items/${item.id}/comments`)).map(({ content }: { content: string }) => content),
    ["The shop closed."],
  );
  assert.deepEqual(await get(`/work-items/${other.id}/comments`), []);

  // Again changes nothing, and adds no second reason.
  assert.equal((await drop(item.id, { reason: "Again" })).status, 200);
  assert.equal((await get(`/work-items/${item.id}/comments`)).length, 1);

  // A column added later gets its way out as soon as it is needed.
  const state = (name: string) => details.states.find((one: WorkflowState) => one.name === name).id;
  const move = (id: string, to: string) =>
    send("POST", `/${workspaceId}/work-items/${id}/transition`, { targetStateId: to });
  assert.equal((await move(item.id, state("Backlog"))).body.data.completedAt, null);
  await send("POST", `/${workspaceId}/workflows/${item.workflowId}/review-state`);
  const review = (await get(`/workflows/${item.workflowId}`)).states.find(({ name }: WorkflowState) => name === "In Review");
  await move(item.id, state("In Progress"));
  assert.equal((await move(item.id, review.id)).status, 200);
  assert.equal((await drop(item.id)).status, 200);

  // What is done was done.
  await move(other.id, state("Backlog"));
  await move(other.id, state("In Progress"));
  await move(other.id, state("Done"));
  assert.equal((await drop(other.id)).status, 409);
  assert.equal((await drop(item.id, { reason: "  " })).status, 400);
});

test("somebody who can only look, or is not a member, decides against nothing", async (t) => {
  const { app, send, workspaceId, item } = await setupItem(t);
  const theirs = await setupItem(t);
  assert.equal((await send("POST", `/${workspaceId}/work-items/${theirs.item.id}/drop`, {})).status, 404);
  assert.equal(await prisma.workflowState.count({ where: { workflowId: theirs.item.workflowId } }), 3);

  const { user, accessToken } = (
    await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: {
        email: `drop-${randomBytes(6).toString("hex")}@example.test`,
        password: randomBytes(9).toString("base64url"),
        displayName: "Vi",
      },
    })
  ).json();
  t.after(() => prisma.user.deleteMany({ where: { id: user.id } }));
  const asOther = async () =>
    (
      await app.inject({
        method: "POST",
        url: `/api/workspaces/${workspaceId}/work-items/${item.id}/drop`,
        payload: {},
        headers: { authorization: `Bearer ${accessToken}` },
      })
    ).statusCode;
  assert.equal(await asOther(), 404);
  await prisma.workspaceMember.create({ data: { workspaceId, userId: user.id, role: "VIEWER" } });
  assert.equal(await asOther(), 403);
  assert.equal(await prisma.workflowState.count({ where: { workflowId: item.workflowId } }), 3);
});

test("the repository in memory makes the same state", async () => {
  const workflows = new InMemoryWorkflowRepository();
  const { id } = await workflows.createWorkflow({ workspaceId: "w", name: "Default", isDefault: true });
  const first = await workflows.ensureDroppedState(id);
  await workflows.addReviewState(id);
  assert.equal((await workflows.ensureDroppedState(id)).id, first.id);
  assert.deepEqual(shape(await workflows.findStatesByWorkflow(id), await workflows.findTransitionsByWorkflow(id)), {
    states: ["Backlog BACKLOG", "In Progress STARTED", "In Review STARTED", "Done COMPLETED", "Won't Do CANCELED"],
    drops: ["Backlog > Won't Do", "In Progress > Won't Do", "In Review > Won't Do", "Won't Do > Backlog"],
  });
});
