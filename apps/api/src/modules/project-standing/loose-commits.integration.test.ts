import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test, { type TestContext } from "node:test";

import { prisma } from "../../infrastructure/database/prisma.js";
import { setupItem } from "../work-management/item.test-support.js";
import type { ProjectStanding, WorkspaceOverview } from "./project-standing.service.js";

const minutes = (count: number) => new Date(Date.now() + count * 60_000).toISOString();

async function setup(t: TestContext) {
  const world = await setupItem(t);
  const { send, workspaceId, projectId } = world;
  const connect = async (name: string, project?: string | null) =>
    (
      await send("POST", `/${workspaceId}/repositories`, {
        name,
        externalId: `acme/${name}`,
        url: `https://github.com/acme/${name}`,
        ...(project !== undefined && { projectId: project }),
      })
    ).body.data.id as string;
  const commit = async (repositoryId: string, message: string, committedAt = minutes(0)) => {
    const externalId = randomBytes(20).toString("hex");
    const { status } = await send("POST", `/${workspaceId}/repositories/${repositoryId}/commits`, {
      externalId,
      message,
      authorName: "Lee",
      authorEmail: "lee-private@example.test",
      committedAt,
      url: `https://github.com/acme/shop/commit/${externalId}`,
    });
    assert.equal(status, 201, message);
  };
  const standing = async (id = projectId) =>
    (await send("GET", `/${workspaceId}/projects/${id}/standing`)).body.data as ProjectStanding;
  const loose = async (id = projectId) => {
    const { commits, ...rest } = (await standing(id)).looseCommits;
    return { ...rest, commits: commits.map(({ message }) => message) };
  };
  const change = (repositoryId: string, body: object) =>
    send("PATCH", `/${workspaceId}/repositories/${repositoryId}`, body);
  return { ...world, connect, commit, standing, loose, change };
}

test("a project lists the commits of its repositories that name no item", async (t) => {
  const { send, workspaceId, projectId, item, connect, commit, standing, loose, change } = await setup(t);
  const other = (await send("POST", `/${workspaceId}/projects`, { name: "Other" })).body.data.id as string;
  const theirItem = (
    await send("POST", `/${workspaceId}/projects/${other}/work-items`, { type: "TASK", title: "Theirs" })
  ).body.data;
  const none = { commits: [], count: 0, mayMiss: false };
  assert.deepEqual(await loose(), none);

  const shop = await connect("shop");
  await commit(shop, "tune the threshold", minutes(10));
  // Nobody said whose it is, so it is only said that something may be missing.
  assert.deepEqual(await loose(), { ...none, mayMiss: true });

  assert.equal((await change(shop, { projectId })).status, 204);
  await commit(shop, `wip (${item.key})`, minutes(11));
  await commit(shop, `for the others (${theirItem.key})`, minutes(12));
  for (const merge of ["Merge pull request #7 from acme/x", "Merge branch 'main' into x", "Merge origin/main into x"]) {
    await commit(shop, merge, minutes(13));
  }
  await commit(shop, "Merge the two carts", minutes(14));
  await commit(await connect("site", other), "their page", minutes(20));
  await commit(await connect("tools", null), "nobody's", minutes(21));
  assert.deepEqual(await loose(), { commits: ["Merge the two carts", "tune the threshold"], count: 2, mayMiss: false });
  assert.deepEqual((await loose(other)).commits, ["their page"]);
  assert.ok(!JSON.stringify(await standing()).includes("lee-private"));

  // It is work on the project: the dates here and on the overview say so.
  const { lastActivityAt } = await standing();
  assert.ok(Date.parse(lastActivityAt!) > Date.now() + 13 * 60_000);
  const overview = (await send("GET", `/${workspaceId}/overview`)).body.data as WorkspaceOverview;
  assert.deepEqual(overview.projects.map(({ id }) => id), [other, projectId]);

  // A note covers what came before it.
  await send("POST", `/${workspaceId}/projects/${projectId}/notes`, { content: "All in order." });
  await prisma.projectNote.updateMany({ where: { projectId }, data: { createdAt: new Date(minutes(12)) } });
  assert.deepEqual((await loose()).commits, ["Merge the two carts"]);
  assert.equal((await standing()).note!.isOutdated, true);

  for (let i = 1; i <= 12; i += 1) await commit(shop, `Small ${i}`, minutes(20 + i));
  const many = await loose();
  assert.equal(many.count, 13);
  assert.equal(many.commits.length, 10);
  assert.equal(many.commits[0], "Small 12");

  // A merge is no work of its own, so it does not say that work went on.
  await commit(shop, "Merge branch 'main' into y", minutes(90));
  assert.ok(Date.parse((await standing()).lastActivityAt!) < Date.now() + 60 * 60_000);
});

test("choosing the project and moving items do not switch each other off", async (t) => {
  const { workspaceId, projectId, connect, change, send } = await setup(t);
  const id = await connect("shop");
  const read = async () => {
    const [found] = (await send("GET", `/${workspaceId}/repositories`)).body.data.repositories;
    return { movesItems: found.movesItems, projectId: found.projectId };
  };
  assert.deepEqual(await read(), { movesItems: false, projectId: null });
  assert.equal((await change(id, { movesItems: true })).status, 204);
  assert.equal((await change(id, { projectId })).status, 204);
  assert.deepEqual(await read(), { movesItems: true, projectId });
  assert.equal((await change(id, { movesItems: false })).status, 204);
  assert.deepEqual(await read(), { movesItems: false, projectId });
  assert.equal((await change(id, { projectId: null })).status, 204);
  assert.deepEqual(await read(), { movesItems: false, projectId: null });
  assert.equal((await change(id, {})).status, 400);
  assert.equal((await change(id, { projectId: "" })).status, 400);
});

test("a repository belongs to a project of its own workspace, and an admin says which", async (t) => {
  const { app, workspaceId, projectId, connect, commit, change, send } = await setup(t);
  const theirs = await setup(t);
  const id = await connect("shop", projectId);
  await commit(id, "stays");
  assert.equal((await change(id, { projectId: theirs.projectId })).status, 404);
  assert.equal((await theirs.change(id, { projectId: theirs.projectId })).status, 404);
  const refused = await send("POST", `/${workspaceId}/repositories`, {
    name: "x",
    externalId: "acme/x",
    url: "https://github.com/acme/x",
    projectId: theirs.projectId,
  });
  assert.equal(refused.status, 404);
  assert.equal(await prisma.repository.count({ where: { workspaceId } }), 1);

  const { user, accessToken } = (
    await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: {
        email: `loose-${randomBytes(6).toString("hex")}@example.test`,
        password: randomBytes(9).toString("base64url"),
        displayName: "Dev",
      },
    })
  ).json();
  t.after(() => prisma.user.deleteMany({ where: { id: user.id } }));
  await prisma.workspaceMember.create({ data: { workspaceId, userId: user.id, role: "DEVELOPER" } });
  const asDeveloper = await app.inject({
    method: "PATCH",
    url: `/api/workspaces/${workspaceId}/repositories/${id}`,
    payload: { projectId: null },
    headers: { authorization: `Bearer ${accessToken}` },
  });
  assert.equal(asDeveloper.statusCode, 403);

  // Without its project the repository is still there, and so is what it holds.
  await prisma.project.delete({ where: { id: projectId } });
  const kept = await prisma.repository.findUniqueOrThrow({ where: { id }, include: { commits: true } });
  assert.equal(kept.projectId, null);
  assert.equal(kept.commits.length, 1);
});
