import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test, { type TestContext } from "node:test";

import { buildApp } from "../../app.js";
import { prisma } from "../../infrastructure/database/prisma.js";
import { createAuthenticationModule } from "../auth/auth.module.js";
import { PrismaProjectRepository } from "../projects/prisma-project.repository.js";
import { PrismaWorkspaceRepository } from "../workspaces/repositories/prisma/prisma-workspace.repository.js";
import { PrismaWorkItemHistoryRepository } from "./repositories/prisma/prisma-work-item-history.repository.js";
import { PrismaWorkItemRepository } from "./repositories/prisma/prisma-work-item.repository.js";
import { PrismaWorkflowRepository } from "./repositories/prisma/prisma-workflow.repository.js";

/** One item in the real database, and a way to save it over HTTP. */
async function setup(t: TestContext) {
  const authentication = createAuthenticationModule({
    accessToken: {
      secret: "a-signing-secret-only-used-by-this-test-file",
      issuer: "devforge",
      audience: "devforge-api",
      expiresInSeconds: 900,
    },
    refreshTokenExpiresInSeconds: 3600,
  });
  const app = buildApp({
    serverOptions: { logger: false },
    authenticationService: authentication.authenticationService,
    accessTokenService: authentication.accessTokenService,
    userRepository: authentication.userRepository,
    workspaceRepository: new PrismaWorkspaceRepository(),
    projectRepository: new PrismaProjectRepository(),
    workItemRepository: new PrismaWorkItemRepository(),
    workflowRepository: new PrismaWorkflowRepository(),
    workItemHistoryRepository: new PrismaWorkItemHistoryRepository(),
  });

  const { user, accessToken } = (
    await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: {
        email: `edits-${randomBytes(6).toString("hex")}@example.test`,
        password: randomBytes(9).toString("base64url"),
        displayName: "Ada",
      },
    })
  ).json();

  const send = async (method: "GET" | "POST" | "PATCH", url: string, payload?: object) => {
    const response = await app.inject({
      method,
      url: `/api/workspaces${url}`,
      headers: { authorization: `Bearer ${accessToken}` },
      ...(payload && { payload }),
    });
    return { status: response.statusCode, body: response.json() };
  };

  const workspace = (await send("POST", "", { name: "Edits" })).body.data;
  t.after(async () => {
    await app.close();
    await prisma.workspace.deleteMany({ where: { id: workspace.id } });
    await prisma.user.deleteMany({ where: { id: user.id } });
  });

  const project = (await send("POST", `/${workspace.id}/projects`, { name: "Shop" }))
    .body.data;
  const created = await send("POST", `/${workspace.id}/projects/${project.id}/work-items`, {
    type: "TASK",
    title: "First title",
    description: "First text",
  });
  assert.equal(created.status, 201);
  const url = `/${workspace.id}/work-items/${created.body.data.id}`;

  return {
    item: created.body.data,
    save: (changes: object) => send("PATCH", url, changes),
    read: async () => (await prisma.workItem.findUniqueOrThrow({ where: { id: created.body.data.id } })),
  };
}

test("a description someone else changed is not replaced, and comes back with the refusal", async (t) => {
  const { item, save, read } = await setup(t);
  const seen = { descriptionVersion: item.descriptionVersion };

  const first = await save({ description: "Ada's text", seen });
  assert.equal(first.status, 200);
  assert.notEqual(first.body.data.descriptionVersion, item.descriptionVersion);

  const late = await save({ description: "Bob's text", seen });
  assert.equal(late.status, 409);
  assert.equal(late.body.error, "TEXT_CHANGED");
  assert.equal(late.body.data.description, "Ada's text");
  assert.equal((await read()).description, "Ada's text");

  // Having seen it, Bob may replace it.
  const again = await save({
    description: "Bob's text",
    seen: { descriptionVersion: late.body.data.descriptionVersion },
  });
  assert.equal(again.status, 200);
  assert.equal((await read()).description, "Bob's text");
});

test("a title someone else changed is not replaced", async (t) => {
  const { save, read } = await setup(t);
  const seen = { title: "First title" };

  assert.equal((await save({ title: "Ada's title", seen })).status, 200);
  const late = await save({ title: "Bob's title", seen });
  assert.equal(late.status, 409);
  assert.equal(late.body.data.title, "Ada's title");
  assert.equal((await read()).title, "Ada's title");

  // Writing what is already there takes nothing away.
  assert.equal((await save({ title: "Ada's title", seen })).status, 200);
});

test("changes to different fields are both kept", async (t) => {
  const { item, save, read } = await setup(t);

  assert.equal((await save({ priority: "URGENT", title: "New title" })).status, 200);
  const other = await save({
    description: "New text",
    seen: { descriptionVersion: item.descriptionVersion },
  });
  assert.equal(other.status, 200);

  const { title, description, priority } = await read();
  assert.deepEqual([title, description, priority], ["New title", "New text", "URGENT"]);
});

test("a refused text takes the rest of its request with it", async (t) => {
  const { item, save, read } = await setup(t);
  await save({ description: "Ada's text" });

  const late = await save({
    description: "Bob's text",
    priority: "LOW",
    seen: { descriptionVersion: item.descriptionVersion },
  });
  assert.equal(late.status, 409);
  assert.equal((await read()).priority, "MEDIUM");
});

test("of many saves at the same moment exactly one goes through", async (t) => {
  const { item, save, read } = await setup(t);
  const texts = ["one", "two", "three", "four", "five"];

  const answers = await Promise.all(
    texts.map((description) =>
      save({ description, seen: { descriptionVersion: item.descriptionVersion } }),
    ),
  );

  const statuses = answers.map(({ status }) => status);
  assert.deepEqual([...statuses].sort(), [200, 409, 409, 409, 409]);
  assert.equal((await read()).description, texts[statuses.indexOf(200)]);
});

test("a client that does not say what it saw can still save", async (t) => {
  const { save, read } = await setup(t);
  assert.equal((await save({ description: null })).status, 200);
  assert.equal((await save({ description: "Back again" })).status, 200);
  assert.equal((await read()).description, "Back again");
});
