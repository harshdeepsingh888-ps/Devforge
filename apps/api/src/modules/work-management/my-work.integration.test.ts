import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";

import { prisma } from "../../infrastructure/database/prisma.js";
import { setupItem } from "./item.test-support.js";
import type { MyWork } from "./services/my-work.service.js";

test("my work is what I still have to do, from every project in use", async (t) => {
  const { app, send, user, workspaceId, projectId, item } = await setupItem(t);
  const states = await prisma.workflowState.findMany({ where: { workflowId: item.workflowId } });
  const project = async (name: string) =>
    (await send("POST", `/${workspaceId}/projects`, { name })).body.data.id as string;
  const add = async (inProject: string, title: string, fields: object = {}) =>
    (
      await send("POST", `/${workspaceId}/projects/${inProject}/work-items`, {
        type: "TASK",
        title,
        assigneeUserId: user.id,
        ...fields,
      })
    ).body.data.id as string;
  const move = (id: string, state: string) =>
    send("POST", `/${workspaceId}/work-items/${id}/transition`, {
      targetStateId: states.find(({ name }) => name === state)!.id,
    });
  const mine = async () => {
    const { status, body } = await send("GET", `/${workspaceId}/my-work`);
    assert.equal(status, 200);
    return body.data as MyWork;
  };
  const titles = (items: MyWork["doing"]) => items.map(({ title }) => title);

  assert.deepEqual(await mine(), { doing: [], waiting: [] });

  const blog = await project("Blog");
  const old = await project("Old");
  await add(projectId, "Later", { priority: "LOW" });
  await add(blog, "Soon", { priority: "URGENT" });
  await add(blog, "Someday", { isIdea: true });
  await move(await add(blog, "Begun"), "In Progress");
  const finished = await add(blog, "Finished");
  await move(finished, "In Progress");
  await move(finished, "Done");
  await add(old, "In an archived project");
  assert.equal((await send("PATCH", `/${workspaceId}/projects/${old}/status`, { status: "ARCHIVED" })).status, 200);

  const work = await mine();
  assert.deepEqual(titles(work.doing), ["Begun"]);
  assert.deepEqual(titles(work.waiting), ["Soon", "Later"]);
  assert.deepEqual(work.waiting[0]!.project, { id: blog, name: "Blog" });
  assert.equal(work.doing[0]!.state, "In Progress");

  // Somebody else gets their own answer, and only inside a workspace of theirs.
  const { accessToken, user: bo } = (
    await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: {
        email: `edits-${randomBytes(6).toString("hex")}@example.test`,
        password: randomBytes(9).toString("base64url"),
        displayName: "Bo",
      },
    })
  ).json();
  t.after(() => prisma.user.deleteMany({ where: { id: bo.id } }));
  const asBo = () =>
    app.inject({
      url: `/api/workspaces/${workspaceId}/my-work`,
      headers: { authorization: `Bearer ${accessToken}` },
    });
  assert.equal((await asBo()).statusCode, 404);
  await prisma.workspaceMember.create({ data: { workspaceId, userId: bo.id, role: "VIEWER" } });
  assert.deepEqual((await asBo()).json().data, { doing: [], waiting: [] });
});
