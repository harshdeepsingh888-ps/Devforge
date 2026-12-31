import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test, { type TestContext } from "node:test";

import { prisma } from "../../infrastructure/database/prisma.js";
import { setupItem } from "../work-management/item.test-support.js";
import type { WorkItem, WorkflowState } from "../work-management/work-management.types.js";
import type { WorkspaceRole } from "./workspace.types.js";

async function setup(t: TestContext) {
  const world = await setupItem(t);
  const { app, send, workspaceId, projectId, item: first, user } = world;
  const w = `/${workspaceId}`;
  const people: string[] = [];
  t.after(() => prisma.user.deleteMany({ where: { id: { in: people } } }));

  const person = async (displayName: string, role?: WorkspaceRole) => {
    const { user: made, accessToken } = (
      await app.inject({
        method: "POST",
        url: "/api/auth/register",
        payload: {
          email: `hand-${randomBytes(6).toString("hex")}@example.test`,
          password: randomBytes(9).toString("base64url"),
          displayName,
        },
      })
    ).json();
    people.push(made.id);
    if (role) await world.join(made.id, role);
    const call = async (method: "GET" | "DELETE", url: string) => {
      const response = await app.inject({
        method,
        url: `/api/workspaces${url}`,
        headers: { authorization: `Bearer ${accessToken}` },
      });
      return { status: response.statusCode, body: response.body ? response.json() : null };
    };
    return { id: made.id as string, call };
  };
  const { states } = (await send("GET", `${w}/workflows/${first.workflowId}`)).body.data as { states: WorkflowState[] };
  const add = async (title: string, assigneeUserId: string, state?: string): Promise<WorkItem> => {
    const item = (await send("POST", `${w}/projects/${projectId}/work-items`, { type: "TASK", title, assigneeUserId })).body.data;
    if (state) {
      const change = { targetStateId: states.find(({ name }) => name === state)!.id };
      const { body } = await send("POST", `${w}/projects/${projectId}/work-items/change`, { itemIds: [item.id], change });
      assert.equal(body.data.changed.length, 1, JSON.stringify(body));
    }
    return item;
  };
  const assigneeOf = async ({ id }: WorkItem) =>
    (await prisma.workItem.findUniqueOrThrow({ where: { id } })).assigneeUserId;
  const remove = (userId: string, handOverTo?: string) =>
    send("DELETE", `${w}/members/${userId}${handOverTo ? `?handOverTo=${handOverTo}` : ""}`);
  const count = (userId: string) => send("GET", `${w}/members/${userId}/open-items`);
  return { ...world, w, owner: user.id, person, add, assigneeOf, remove, count };
}

test("open items go to the one who was chosen, finished ones keep the name", async (t) => {
  const { w, send, owner, person, add, assigneeOf, remove, count } = await setup(t);
  const [nisha, ravi] = [await person("Nisha", "DEVELOPER"), await person("Ravi", "DEVELOPER")];
  const [open, begun, done] = [
    await add("Open", nisha.id),
    await add("Begun", nisha.id, "In Progress"),
    await add("Done", nisha.id, "Done"),
  ];
  const dropped = await add("Dropped", nisha.id);
  await send("POST", `${w}/work-items/${dropped.id}/drop`, {});
  const other = await add("Not hers", owner);
  assert.deepEqual((await count(nisha.id)).body.data, { count: 2 });

  assert.equal((await remove(nisha.id, ravi.id)).status, 204);
  assert.deepEqual(
    await Promise.all([open, begun, done, dropped, other].map(assigneeOf)),
    [ravi.id, ravi.id, nisha.id, nisha.id, owner],
  );
  assert.equal((await count(nisha.id)).status, 404, "she is no member any more");

  const last = async (item: WorkItem) => (await send("GET", `${w}/work-items/${item.id}/history`)).body.data.at(-1);
  const entry = await last(open);
  assert.deepEqual(
    [entry.action, entry.actorUserId, entry.fromAssignee?.displayName, entry.toAssignee?.displayName],
    ["UPDATED", owner, "Nisha", "Ravi"],
  );
  assert.deepEqual(JSON.parse(entry.metadataJson), { changes: [{ field: "assignee" }] });
  assert.equal((await last(done)).action, "TRANSITIONED", "nothing happened to it");
});

test("without a choice they go to nobody, and the history says that too", async (t) => {
  const { w, send, person, add, assigneeOf, remove } = await setup(t);
  const nisha = await person("Nisha", "DEVELOPER");
  const item = await add("Open", nisha.id);
  assert.equal((await remove(nisha.id)).status, 204);
  assert.equal(await assigneeOf(item), null);
  const { fromAssignee, toAssignee } = (await send("GET", `${w}/work-items/${item.id}/history`)).body.data.at(-1);
  assert.deepEqual([fromAssignee?.displayName, toAssignee], ["Nisha", null]);
});

test("only another member who can edit gets them, or nobody is removed", async (t) => {
  const { person, add, assigneeOf, remove, count } = await setup(t);
  const [nisha, vera, stranger] = [await person("Nisha", "DEVELOPER"), await person("Vera", "VIEWER"), await person("Stranger")];
  const item = await add("Open", nisha.id);
  for (const receiver of [vera.id, stranger.id, nisha.id, "nobody"]) {
    const { status, body } = await remove(nisha.id, receiver);
    assert.deepEqual([status, body.error], [409, "HAND_OVER_NOT_POSSIBLE"]);
  }
  assert.equal(await assigneeOf(item), nisha.id);
  assert.equal((await count(nisha.id)).status, 200, "she is still a member");
});

test("a viewer who leaves gives work to nobody, and a stranger learns nothing", async (t) => {
  const { w, send, owner, person, add, assigneeOf } = await setup(t);
  const [vera, stranger] = [await person("Vera", "DEVELOPER"), await person("Stranger")];
  const item = await add("From before", vera.id);
  assert.equal((await send("PATCH", `${w}/members/${vera.id}`, { role: "VIEWER" })).status, 200);
  assert.equal((await vera.call("DELETE", `${w}/members/${vera.id}?handOverTo=${owner}`)).status, 403);
  assert.equal(await assigneeOf(item), vera.id);
  assert.equal((await stranger.call("GET", `${w}/members/${vera.id}/open-items`)).status, 404);
  assert.equal((await vera.call("DELETE", `${w}/members/${vera.id}`)).status, 204);
  assert.equal(await assigneeOf(item), null);
});

test("nothing is handed to somebody who is removed at the same moment", async (t) => {
  const { workspaceId, person, add, assigneeOf, remove } = await setup(t);
  for (let round = 0; round < 6; round += 1) {
    const [a, b] = [await person(`A${round}`, "DEVELOPER"), await person(`B${round}`, "DEVELOPER")];
    const item = await add(`Open ${round}`, a.id);
    await Promise.all([remove(a.id, b.id), remove(b.id)]);
    const assignee = await assigneeOf(item);
    const isMember = assignee === null || (await prisma.workspaceMember.count({ where: { workspaceId, userId: assignee } })) === 1;
    assert.ok(isMember, `round ${round}`);
  }
});
