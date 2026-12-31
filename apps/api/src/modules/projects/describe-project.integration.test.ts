import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";

import { prisma } from "../../infrastructure/database/prisma.js";
import type { ProjectStanding } from "../project-standing/project-standing.service.js";
import { setupItem } from "../work-management/item.test-support.js";
import { aboutOf, describeProject } from "./describe-project.js";
import { PrismaProjectRepository } from "./prisma-project.repository.js";
import { InMemoryProjectRepository } from "./project.repository.js";

test("what a project is about is written on its status, never over an unread text", async (t) => {
  const { send, workspaceId, projectId } = await setupItem(t);
  const about = async () =>
    ((await send("GET", `/${workspaceId}/projects/${projectId}/standing`)).body.data as ProjectStanding).about;
  const write = (description: unknown, seenVersion: unknown, id = projectId, workspace = workspaceId) =>
    send("PUT", `/${workspace}/projects/${id}/description`, { description, seenVersion });

  const empty = await about();
  assert.equal(empty.text, "");
  const saved = await write("  Start: `npm run dev`\nhttps://shop.example.test  ", empty.version);
  assert.equal(saved.status, 200);
  assert.equal(saved.body.data.text, "Start: `npm run dev`\nhttps://shop.example.test");
  assert.deepEqual(await about(), saved.body.data);

  const late = await write("Mine", empty.version);
  assert.equal(late.status, 409);
  assert.equal(late.body.error, "TEXT_CHANGED");
  assert.deepEqual(late.body.data, saved.body.data);
  assert.deepEqual(await about(), saved.body.data);

  assert.equal((await write("x".repeat(5_000), saved.body.data.version)).status, 200);
  const { version } = await about();
  for (const [text, seen] of [["x".repeat(5_001), version], ["x", undefined]]) {
    assert.equal((await write(text, seen)).status, 400);
  }
  assert.deepEqual((await write("   ", version)).body.data, empty, "an empty text removes it");
  assert.equal((await prisma.project.findUniqueOrThrow({ where: { id: projectId } })).description, null);
  assert.equal((await write("x", empty.version, "nope")).status, 404);

  const theirs = await setupItem(t);
  assert.equal((await write("x", empty.version, theirs.projectId)).status, 404);
});

test("somebody who can only read cannot write it", async (t) => {
  const { app, send, workspaceId, projectId } = await setupItem(t);
  const { user, accessToken } = (
    await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: {
        email: `about-${randomBytes(6).toString("hex")}@example.test`,
        password: randomBytes(9).toString("base64url"),
        displayName: "Someone",
      },
    })
  ).json();
  t.after(() => prisma.user.deleteMany({ where: { id: user.id } }));
  await prisma.workspaceMember.create({ data: { workspaceId, userId: user.id, role: "VIEWER" } });
  const { version } = ((await send("GET", `/${workspaceId}/projects/${projectId}/standing`)).body
    .data as ProjectStanding).about;
  const write = async () =>
    (
      await app.inject({
        method: "PUT",
        url: `/api/workspaces/${workspaceId}/projects/${projectId}/description`,
        payload: { description: "x", seenVersion: version },
        headers: { authorization: `Bearer ${accessToken}` },
      })
    ).statusCode;
  assert.equal(await write(), 403);
  await prisma.workspaceMember.updateMany({ where: { userId: user.id }, data: { role: "DEVELOPER" } });
  assert.equal(await write(), 200);
});

test("of two who write at the same moment, one is told", async (t) => {
  const { workspaceId, projectId } = await setupItem(t);
  const inMemory = new InMemoryProjectRepository();
  const simple = await inMemory.create({ workspaceId, name: "Shop" });
  for (const [projects, id] of [[new PrismaProjectRepository(), projectId], [inMemory, simple.id]] as const) {
    const before = (await projects.findById(workspaceId, id))!;
    const target = { workspaceId, projectId: id, seenVersion: aboutOf(before).version };
    const results = await Promise.all(
      ["One", "Two"].map((text) => describeProject(projects, { ...target, text })),
    );
    assert.deepEqual(results.map((result) => result!.isSaved).sort(), [false, true]);
    const stored = (await projects.findById(workspaceId, id))!.description;
    assert.ok(results.every((result) => result!.about.text === stored));
  }
});
