import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test, { type TestContext } from "node:test";

import { prisma } from "../../infrastructure/database/prisma.js";
import { setupItem } from "../work-management/item.test-support.js";
import type { ProjectReleases, RecentRelease } from "./project-releases.service.js";

async function setup(t: TestContext) {
  const world = await setupItem(t);
  const { send, workspaceId, projectId } = world;
  const url = `/${workspaceId}/projects/${projectId}/releases`;
  const add = async (title: string, fields: object = {}) =>
    (await send("POST", `/${workspaceId}/projects/${projectId}/work-items`, { type: "TASK", title, ...fields }))
      .body.data as { id: string; key: string; workflowId: string };
  const move = async (state: string, ...items: { id: string; workflowId: string }[]) => {
    const { id } = await prisma.workflowState.findFirstOrThrow({
      where: { workflowId: items[0]!.workflowId, name: state },
    });
    const { status, body } = await send("POST", `/${workspaceId}/projects/${projectId}/work-items/change`, {
      itemIds: items.map((item) => item.id),
      change: { targetStateId: id },
    });
    assert.deepEqual([status, body.data.refused], [200, []]);
  };
  const read = async () => {
    const { unreleased, releases } = (await send("GET", url)).body.data as ProjectReleases;
    return {
      unreleased: unreleased.map(({ title }) => title),
      releases: releases.map(({ name, items }) => [name, items.map(({ title }) => title)]),
    };
  };
  return { ...world, url, add, move, read, release: (name: string) => send("POST", url, { name }) };
}

test("a release takes what is finished and in none yet", async (t) => {
  const { url, add, move, read, release, send, workspaceId, projectId } = await setup(t);
  const epic = await add("Payments", { type: "EPIC" });
  const [one, two] = [await add("One", { parentId: epic.id }), await add("Two")];
  await add("Only an idea", { isIdea: true });
  assert.deepEqual(await read(), { unreleased: [], releases: [] });
  assert.equal((await release("v1")).body.error, "NOTHING_TO_RELEASE");

  await move("Done", one, two, epic);
  assert.deepEqual((await read()).unreleased, ["One", "Two"], "a group is not work of its own");
  const first = await release(" v1 ");
  assert.equal(first.status, 201);
  const [made] = (first.body.data as ProjectReleases).releases;
  assert.deepEqual([made!.name, made!.by, made!.canRemove], ["v1", "Ada", true]);
  assert.ok(Math.abs(Date.parse(made!.releasedAt) - Date.now()) < 60_000);
  assert.deepEqual(await read(), { unreleased: [], releases: [["v1", ["One", "Two"]]] });

  // Opened again it stays in what went out, and finished once more it goes out again.
  await move("In Progress", one);
  assert.deepEqual(await read(), { unreleased: [], releases: [["v1", ["One", "Two"]]] });
  await move("Done", one, await add("Three"));
  assert.deepEqual((await read()).unreleased, ["One", "Three"]);
  assert.equal((await release("v1")).body.error, "RELEASE_NAME_TAKEN");
  assert.equal((await release("v2")).status, 201);
  const both = [["v2", ["One", "Three"]], ["v1", ["One", "Two"]]];
  assert.deepEqual(await read(), { unreleased: [], releases: both });

  // Decided against is not finished.
  const dropped = await add("Fax");
  const drop = await send("POST", `/${workspaceId}/projects/${projectId}/work-items/change`, {
    itemIds: [dropped.id],
    change: { drop: {} },
  });
  assert.equal(drop.body.data.changed.length, 1);
  assert.deepEqual((await read()).unreleased, []);

  const newest = ((await send("GET", url)).body.data as ProjectReleases).releases[0]!;
  assert.equal((await send("DELETE", `${url}/${newest.id}`)).status, 204);
  assert.deepEqual(await read(), { unreleased: ["One", "Three"], releases: [["v1", ["One", "Two"]]] });
  assert.equal((await send("DELETE", `${url}/${newest.id}`)).status, 404);
  assert.equal(await prisma.workItem.count({ where: { id: { in: [one.id, two.id] } } }), 2);

  for (const name of ["", "   ", "x".repeat(51)]) assert.equal((await release(name)).status, 400, name);
});

test("the releases of all projects are listed, the newest first", async (t) => {
  const { add, move, release, send, workspaceId, projectId } = await setup(t);
  await move("Done", await add("One"), await add("Two"));
  await release("v1");
  await move("Done", await add("Three"));
  await release("v2");
  const recent = async (query = "") =>
    (await send("GET", `/${workspaceId}/project-releases${query}`)).body.data as RecentRelease[];
  assert.deepEqual(
    (await recent()).map(({ name, itemCount, projectName, byAssistant }) => [name, itemCount, projectName, byAssistant]),
    [["v2", 1, "Shop", false], ["v1", 2, "Shop", false]],
  );

  await prisma.projectRelease.updateMany({
    where: { projectId, name: "v1" },
    data: { createdAt: new Date(Date.now() - 40 * 24 * 60 * 60 * 1000) },
  });
  assert.equal((await recent()).length, 1);
  assert.equal((await recent("?days=90")).length, 2);
  assert.equal((await send("GET", `/${workspaceId}/project-releases?days=0`)).status, 400);
});

test("two people at once make one release", async (t) => {
  const { add, move, read, release } = await setup(t);
  await move("Done", await add("One"), await add("Two"));
  const answers = await Promise.all(["a", "b", "c", "a"].map(release));
  assert.deepEqual(answers.map(({ status }) => status).sort(), [201, 409, 409, 409]);
  assert.equal((await read()).releases.length, 1);
});

test("a developer removes only their own release, and somebody who left keeps nothing back", async (t) => {
  const { app, add, move, release, send, url, workspaceId } = await setup(t);
  await move("Done", await add("One"));
  const made = ((await release("v1")).body.data as ProjectReleases).releases[0]!;

  const { user: dev, accessToken } = (
    await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: {
        email: `release-${randomBytes(6).toString("hex")}@example.test`,
        password: randomBytes(9).toString("base64url"),
        displayName: "Dev",
      },
    })
  ).json();
  t.after(() => prisma.user.deleteMany({ where: { id: dev.id } }));
  await send("POST", `/${workspaceId}/members`, { userId: dev.id, role: "DEVELOPER" });
  const asDev = (method: "GET" | "POST" | "DELETE", path: string, payload?: object) =>
    app.inject({
      method,
      url: `/api/workspaces${path}`,
      headers: { authorization: `Bearer ${accessToken}` },
      ...(payload && { payload }),
    });

  assert.equal((await asDev("GET", url)).json().data.releases[0].canRemove, false);
  assert.equal((await asDev("DELETE", `${url}/${made.id}`)).statusCode, 403);
  await move("Done", await add("Two"));
  const theirs = (await asDev("POST", url, { name: "v2" })).json().data.releases[0];
  assert.deepEqual([theirs.by, theirs.canRemove], ["Dev", true]);

  await prisma.projectRelease.update({ where: { id: theirs.id }, data: { authorUserId: null } });
  const [orphan] = ((await send("GET", url)).body.data as ProjectReleases).releases;
  assert.deepEqual([orphan!.name, orphan!.by, orphan!.canRemove], ["v2", null, true]);
  assert.equal((await asDev("DELETE", `${url}/${theirs.id}`)).statusCode, 403);
});
