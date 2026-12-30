import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";

import { prisma } from "../../infrastructure/database/prisma.js";
import { setupItem } from "./item.test-support.js";
import { InMemoryWorkflowRepository } from "./repositories/memory/in-memory-workflow.repository.js";
import type { StateTransition, WorkflowState } from "./work-management.types.js";

/** The states in order, and every allowed move, by name. */
const shape = (states: readonly WorkflowState[], transitions: readonly StateTransition[]) => {
  const nameOf = (id: string) => states.find((state) => state.id === id)!.name;
  return {
    states: [...states]
      .sort((a, b) => a.position - b.position)
      .map(({ name, category, position }) => `${position} ${name} ${category}`),
    moves: transitions
      .map(({ fromStateId, toStateId }) => `${nameOf(fromStateId)} > ${nameOf(toStateId)}`)
      .sort(),
  };
};

const WITH_REVIEW = {
  states: ["0 Backlog BACKLOG", "1 In Progress STARTED", "2 In Review STARTED", "3 Done COMPLETED"],
  moves: [
    "Backlog > In Progress",
    "Done > In Progress",
    "In Progress > Backlog",
    "In Progress > Done",
    "In Progress > In Review",
    "In Review > Done",
    "In Review > In Progress",
  ],
};

test("a review column comes between the work and the end, once, however often it is added", async (t) => {
  const { workspaceId, projectId, item, send } = await setupItem(t);
  const add = () => send("POST", `/${workspaceId}/workflows/${item.workflowId}/review-state`);

  const answers = await Promise.all([add(), add(), add()]);
  for (const { status, body } of [...answers, await add()]) {
    assert.equal(status, 200);
    assert.deepEqual(shape(body.data.states, body.data.transitions), WITH_REVIEW);
  }

  // The moves work over the API, and reading the default workflow again changes nothing.
  const states = answers[0]!.body.data.states as WorkflowState[];
  const idOf = (name: string) => states.find((state) => state.name === name)!.id;
  const move = async (name: string) =>
    (await send("POST", `/${workspaceId}/work-items/${item.id}/transition`, { targetStateId: idOf(name) })).status;
  assert.equal(await move("In Review"), 400, "not from the backlog");
  assert.equal(await move("In Progress"), 200);
  assert.equal(await move("In Review"), 200);
  const { body } = await send("GET", `/${workspaceId}/projects/${projectId}/standing`);
  assert.deepEqual(body.data.counts, { done: 0, doing: 1, waiting: 0, total: 1 });
  assert.equal(body.data.doing[0].state, "In Review");
  assert.equal(await move("Done"), 200);
  await send("POST", `/${workspaceId}/projects/${projectId}/work-items`, { type: "TASK", title: "Next" });
  const after = await send("GET", `/${workspaceId}/workflows/${item.workflowId}`);
  assert.deepEqual(shape(after.body.data.states, after.body.data.transitions), WITH_REVIEW);
});

test("only an owner or admin adds it, and only to a workflow of the workspace", async (t) => {
  const { app, workspaceId, item, send } = await setupItem(t);
  const theirs = await setupItem(t);
  assert.equal((await send("POST", `/${workspaceId}/workflows/${theirs.item.workflowId}/review-state`)).status, 404);
  assert.equal((await send("POST", `/${workspaceId}/workflows/nope/review-state`)).status, 404);

  const { user, accessToken } = (
    await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: {
        email: `review-${randomBytes(6).toString("hex")}@example.test`,
        password: randomBytes(9).toString("base64url"),
        displayName: "Dev",
      },
    })
  ).json();
  t.after(() => prisma.user.deleteMany({ where: { id: user.id } }));
  const asOther = async (workflow: string) =>
    (
      await app.inject({
        method: "POST",
        url: `/api/workspaces/${workflow}/review-state`,
        headers: { authorization: `Bearer ${accessToken}` },
      })
    ).statusCode;
  const url = `${workspaceId}/workflows/${item.workflowId}`;
  assert.equal(await asOther(url), 404);
  for (const [role, status] of [["VIEWER", 403], ["DEVELOPER", 403], ["ADMIN", 200]] as const) {
    await prisma.workspaceMember.upsert({
      where: { workspaceId_userId: { workspaceId, userId: user.id } },
      create: { workspaceId, userId: user.id, role },
      update: { role },
    });
    assert.equal(await asOther(url), status, role);
  }
  assert.equal(await prisma.workflowState.count({ where: { workflowId: theirs.item.workflowId } }), 3);
});

test("the repository in memory does the same", async () => {
  const workflows = new InMemoryWorkflowRepository();
  const { id } = await workflows.createWorkflow({ workspaceId: "w", name: "Default", isDefault: true });
  await workflows.addReviewState(id);
  await workflows.addReviewState(id);
  await workflows.findDefaultWorkflow("w");
  assert.deepEqual(
    shape(await workflows.findStatesByWorkflow(id), await workflows.findTransitionsByWorkflow(id)),
    WITH_REVIEW,
  );
});
