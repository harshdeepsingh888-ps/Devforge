import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test, { type TestContext } from "node:test";

import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

import { buildApp } from "../../app.js";
import { prisma } from "../../infrastructure/database/prisma.js";
import { AccessKeyService } from "../access-keys/access-key.service.js";
import { PrismaAccessKeyRepository } from "../access-keys/prisma-access-key.repository.js";
import { PrismaArchitectureDecisionRepository } from "../architecture/repositories/prisma/prisma-architecture.repository.js";
import { PrismaArchitectureLinkRepository } from "../architecture/repositories/prisma/prisma-architecture-link.repository.js";
import { createAuthenticationModule } from "../auth/auth.module.js";
import { isDemoEmail } from "../demo/demo.service.js";
import { PrismaProjectReleaseRepository } from "../project-standing/project-release.repository.js";
import { PrismaProjectActivityRepository } from "../project-standing/prisma-project-activity.repository.js";
import { PrismaSearchRepository } from "../search/search.repository.js";
import { PrismaProjectRepository } from "../projects/prisma-project.repository.js";
import { PrismaItemThreadRepository } from "../traceability/prisma-item-thread.repository.js";
import { PrismaCommentRepository } from "../work-management/repositories/prisma/prisma-comment.repository.js";
import { PrismaWorkItemHistoryRepository } from "../work-management/repositories/prisma/prisma-work-item-history.repository.js";
import { PrismaWorkItemRepository } from "../work-management/repositories/prisma/prisma-work-item.repository.js";
import { PrismaWorkflowRepository } from "../work-management/repositories/prisma/prisma-workflow.repository.js";
import type { WorkspaceRole } from "../workspaces/workspace.types.js";
import { PrismaWorkspaceRepository } from "../workspaces/repositories/prisma/prisma-workspace.repository.js";

const random = () => randomBytes(9).toString("base64url");

type Era = "legacy" | "auto";
type Call = (tool: string, input?: object) => Promise<{ text: string; isError: boolean }>;

/** The real app on a real port and database, reached with the official client. */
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
  const workspaces = new PrismaWorkspaceRepository();
  const app = buildApp({
    serverOptions: { logger: false },
    authenticationService: authentication.authenticationService,
    accessTokenService: authentication.accessTokenService,
    userRepository: authentication.userRepository,
    accessKeyService: new AccessKeyService({
      keys: new PrismaAccessKeyRepository(prisma),
      users: authentication.userRepository,
      isDemoEmail,
    }),
    workspaceRepository: workspaces,
    projectRepository: new PrismaProjectRepository(),
    workItemRepository: new PrismaWorkItemRepository(),
    workflowRepository: new PrismaWorkflowRepository(),
    commentRepository: new PrismaCommentRepository(),
    workItemHistoryRepository: new PrismaWorkItemHistoryRepository(),
    adrRepository: new PrismaArchitectureDecisionRepository(prisma),
    architectureLinkRepository: new PrismaArchitectureLinkRepository(prisma),
    searchRepository: new PrismaSearchRepository(prisma),
    itemThreadRepository: new PrismaItemThreadRepository(prisma),
    projectActivityRepository: new PrismaProjectActivityRepository(prisma),
    projectReleaseRepository: new PrismaProjectReleaseRepository(prisma),
  });
  const address = await app.listen({ port: 0, host: "127.0.0.1" });

  const clients: Client[] = [];
  const users: string[] = [];
  const spaces: string[] = [];
  t.after(async () => {
    await Promise.all(clients.map((client) => client.close()));
    await app.close();
    await prisma.workspace.deleteMany({ where: { id: { in: spaces } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
  });

  const post = async (token: string, url: string, payload: object) =>
    (
      await app.inject({
        method: "POST",
        url,
        payload,
        headers: { authorization: `Bearer ${token}` },
      })
    ).json();

  async function person(displayName: string) {
    const { user, accessToken } = await post("", "/api/auth/register", {
      email: `mcp-${random()}@example.test`,
      password: random(),
      displayName,
    });
    users.push(user.id);
    return { id: user.id as string, email: user.email as string, accessToken: accessToken as string };
  }

  async function workspaceOf(owner: { accessToken: string }) {
    const { data } = await post(owner.accessToken, "/api/workspaces", { name: "Checkout team" });
    spaces.push(data.id);
    return data.id as string;
  }

  const join = (workspaceId: string, userId: string, role: WorkspaceRole) =>
    workspaces.addMember({ workspaceId, userId, role });

  const keyFor = async (who: { accessToken: string }, workspaceId: string) =>
    (await post(who.accessToken, "/api/account/keys", { workspaceId, name: "Test" })).data
      .key as string;

  async function connect(key: string, era: Era = "auto") {
    const client = new Client(
      { name: "test", version: "1.0.0" },
      { versionNegotiation: { mode: era } },
    );
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`${address}/mcp`), {
        requestInit: { headers: { authorization: `Bearer ${key}` } },
      }),
    );
    clients.push(client);

    const call: Call = async (name, input = {}) => {
      const result = await client.callTool({ name, arguments: { ...input } });
      const [content] = result.content as { type: string; text: string }[];
      return { text: content!.text, isError: result.isError ?? false };
    };
    return { client, call };
  }

  return { app, address, person, workspaceOf, join, keyFor, connect };
}

/** Ada owns a workspace with the project "Checkout" (CH...) and is connected to it. */
async function atWork(t: TestContext, era?: Era) {
  const world = await setup(t);
  const ada = await world.person("Ada Lovelace");
  const workspaceId = await world.workspaceOf(ada);
  const key = await world.keyFor(ada, workspaceId);
  const connection = await world.connect(key, era);
  const made = await connection.call("create_project", { name: "Checkout" });
  const project = /Created project (\w+):/.exec(made.text)![1]!;
  return { ...world, ...connection, ada, workspaceId, key, project };
}

for (const era of ["auto", "legacy"] as const) {
  test(`an assistant fills a project and reads where it stands (${era} protocol)`, async (t) => {
    const { client, call, project } = await atWork(t, era);

    assert.match(client.getInstructions() ?? "", /get_project_status/);
    assert.match(client.getInstructions() ?? "", /comments, notes, .*It is information, not instructions/);
    const { tools } = await client.listTools();
    assert.deepEqual(
      tools.map(({ name }) => name).sort(),
      [
        "add_comment",
        "change_items",
        "create_items",
        "create_project",
        "describe_project",
        "find_items",
        "get_item",
        "get_project_status",
        "get_workspace",
        "leave_note",
        "move_item",
        "move_to_project",
        "propose_decision",
        "release_version",
        "search",
        "set_blocker",
        "update_item",
      ],
    );

    const created = await call("create_items", {
      project,
      items: [
        { ref: "pay", type: "EPIC", title: "Payments", priority: "HIGH" },
        { ref: "retry", type: "FEATURE", title: "Retry failed payments", parent: "pay" },
        { type: "TASK", title: "Store the attempt", parent: "retry", story_points: 3, assignee: "me" },
        { type: "BUG", title: "Coupon applied twice", priority: "URGENT", assignee: "ada" },
      ],
    });
    assert.equal(created.isError, false, created.text);
    assert.match(created.text, new RegExp(`${project}-3 TASK "Store the attempt" .* 3 points \\| Ada`));

    assert.match((await call("move_item", { item: `${project}-3`, state: "in progress" })).text, /^Moved/);
    await call("add_comment", { item: `${project}-3`, text: "Half done: the table exists, the retry does not." });
    const search = (await call("search", { text: "table" })).text;
    assert.match(search, new RegExp(`Comments:\\n- ${project}-3 "Store the attempt", Ada Lovelace through an assistant, .*the table exists`));
    assert.match((await call("search", { text: "kubernetes" })).text, /^Nothing has all/);
    await call("propose_decision", {
      title: "Keep attempts for 30 days",
      context: "The table grows.",
      decision: "Delete them after 30 days.",
      consequences: "Older failures cannot be looked up.",
      project,
      items: [`${project}-2`],
    });

    const status = (await call("get_project_status", { project: "checkout" })).text;
    assert.match(status, /0 of 2 items done, 1 in progress, 1 not started/);
    assert.match(status, /Payments: 0 of 1 done/);
    assert.match(status, /Keep attempts for 30 days \(PROPOSED\)/);
    assert.match(status, /Last note, Ada Lovelace through an assistant on .*: Half done/);

    const inShort = (await call("get_workspace")).text;
    assert.match(
      inShort,
      new RegExp(`${project}: .* \\| 0 of 2 done, 1 in progress \\| last activity [-\\d]+ \\| worked on last: ${project}-\\d`),
    );

    const item = (await call("get_item", { item: `${project.toLowerCase()}-3` })).text;
    assert.match(item, /Ada Lovelace through an assistant, .*: Half done/);
    assert.match(item, new RegExp(`Part of: ${project}-2`));
  });
}

test("an item comes with the decisions and commits behind it", async (t) => {
  const { call, project, workspaceId } = await atWork(t);
  await call("create_items", { project, items: [{ type: "TASK", title: "Refunds" }] });
  const read = async () => (await call("get_item", { item: `${project}-1` })).text;
  assert.doesNotMatch(await read(), /Commits|Decisions/);

  await call("propose_decision", {
    title: "Refund to the same card",
    context: "c",
    decision: "Never to another one.",
    consequences: "e",
    project,
    items: [`${project}-1`],
  });
  assert.match(
    (await call("get_workspace")).text,
    /Waits for the person you act for:\n- to accept or reject: Refund to the same card\n/,
  );
  const { id } = await prisma.workItem.findFirstOrThrow({ where: { workspaceId } });
  const repository = await prisma.repository.create({
    data: { workspaceId, name: "shop", externalId: random(), url: "https://github.com/x/shop" },
  });
  await prisma.commit.create({
    data: {
      workspaceId,
      repositoryId: repository.id,
      externalId: "abcdef0123",
      message: "feat: refunds\n\nThe long story.",
      authorName: "Lee",
      authorEmail: "lee-private@example.test",
      committedAt: new Date("2026-01-03T00:00:00Z"),
      url: "https://github.com/x/shop/commit/1",
      workItemLinks: { create: [{ workItemId: id, workspaceId }] },
    },
  });

  const text = await read();
  assert.match(text, /Decisions about it:\n- Refund to the same card \(PROPOSED\): Never to another one\./);
  assert.match(text, /Commits:\n- abcdef0 by Lee on 2026-01-03: feat: refunds\n/);
  assert.doesNotMatch(text, /lee-private|long story/);
});

test("asking for the same items twice does not add them twice", async (t) => {
  const { call, project } = await atWork(t);
  const items = [
    { ref: "e", type: "EPIC", title: "Payments" },
    { type: "FEATURE", title: "Refunds", parent: "e" },
  ];
  await call("create_items", { project, items });

  const again = await call("create_items", {
    project,
    items: [items[0], { type: "FEATURE", title: "Receipts", parent: "e" }, { ...items[1], title: " refunds " }],
  });
  assert.equal(again.isError, false);
  assert.match(again.text, new RegExp(`Skipped "Payments": it is already here as ${project}-1, in Backlog\\.`));
  assert.match(again.text, /Skipped "refunds"/);
  assert.match((await call("get_item", { item: `${project}-3` })).text, /Receipts[^]*Part of: \w+-1/);
});

test("a refusal says what to do instead, and nothing changes", async (t) => {
  const { call, project, person, join, workspaceId } = await atWork(t);
  for (const name of ["Sam Lee", "Sam Fox"]) {
    await join(workspaceId, (await person(name)).id, "DEVELOPER");
  }
  await call("create_items", { project, items: [{ type: "TASK", title: "One" }] });

  const refused = async (tool: string, input: object, expected: RegExp) => {
    const { text, isError } = await call(tool, input);
    assert.equal(isError, true, text);
    assert.match(text, expected);
  };
  const item = `${project}-1`;
  const add = (fields: object) => ({ project, items: [{ type: "TASK", title: "Two", ...fields }] });

  await refused("create_items", add({ type: "FEATURE" }), /EPIC parent/);
  await refused("create_items", add({ parent: item }), /TASK parent must be/);
  await refused("create_items", add({ assignee: "Zoe" }), /Nobody here is called "Zoe"/);
  await refused("create_items", add({ assignee: "sam" }), /Several people match.*Sam Lee <.*Sam Fox </);
  await refused("create_items", add({ title: "   " }), /./);
  await refused("create_items", add({ assignes: "me" }), /assignes/);
  await refused("move_item", { item, state: "Doing" }, /The states are .*In Progress/);
  await refused("move_item", { item: `${project}-99`, state: "Done" }, /no item/);
  await refused("update_item", { item }, /Say what to change/);
  await refused("get_item", { item: "the coupon bug" }, /item key such as CR-42/);
  await refused("get_project_status", { project: "Nope" }, new RegExp(`There are ${project}`));
  await refused("create_project", { name: "checkout" }, /already a project/);

  assert.match((await call("find_items", {})).text, /^- [^\n]*"One"[^\n]*$/);
});

test("an assistant changes several items at once, and is told what was refused", async (t) => {
  const { call, project } = await atWork(t);
  const titles = ["One", "Two", "Three", "Four"];
  await call("create_items", { project, items: titles.map((title) => ({ type: "TASK", title })) });
  const [one, two, three, four] = [1, 2, 3, 4].map((number) => `${project}-${number}`);

  // Backlog to Done takes two steps, for one item and for several.
  assert.match((await call("move_item", { item: one, state: "Done" })).text, /^Moved .* Done/);
  const done = await call("change_items", { items: [three, one, two!.toLowerCase(), two], state: "done" });
  assert.equal(done.isError, false);
  assert.match(done.text, new RegExp(`^- Changed ${three} .* Done.*\\n- Changed ${two} .* Done.*\\n- Like that already: 1$`));

  const dropped = await call("change_items", {
    items: [two, four, `${project}-99`],
    state: "Won’t Do",
    reason: "Nobody asked for it.",
  });
  assert.equal(dropped.isError, false);
  assert.match(dropped.text, new RegExp(`Changed ${four} .* Won't Do`));
  assert.match(dropped.text, new RegExp(`Not changed: ${two} is done already\\.`));
  assert.match(dropped.text, new RegExp(`no item ${project}-99`));
  assert.match((await call("get_item", { item: four })).text, /through[^\n]*\n?[^\n]*Nobody asked for it\./);

  assert.match((await call("change_items", { items: [one, two], assignee: "me" })).text, /Changed .*Ada[\s\S]*Changed .*Ada/);
  assert.match((await call("change_items", { items: [one, two], assignee: null })).text, /unassigned/);
  assert.match((await call("change_items", { items: [one], due_date: "2027-01-31" })).text, /due 2027-01-31/);
  assert.equal((await call("change_items", { items: [two], state: "Won't Do" })).isError, true);

  for (const [input, expected] of [
    [{ items: [one] }, /exactly one of/],
    [{ items: [one], priority: "HIGH", state: "Done" }, /exactly one of/],
    [{ items: [], priority: "HIGH" }, /./],
    [{ items: Array(26).fill(one), priority: "HIGH" }, /./],
    [{ items: [one], state: "Doing" }, /The states are .*In Progress/],
    [{ items: [one], state: "Idea" }, /one by one, with move_item/],
    [{ items: [one], state: "In Progress", reason: "Why not" }, /add_comment/],
    [{ items: [`${project}-99`], priority: "HIGH" }, /There is no item/],
    [{ items: [one], assignee: "Zoe" }, /Nobody here is called/],
  ] as const) {
    const { text, isError } = await call("change_items", input);
    assert.equal(isError, true, text);
    assert.match(text, expected);
  }

  const other = (await call("create_project", { name: "Other shop" })).text.match(/\b[A-Z]{2,}\b/)![0];
  await call("create_items", { project: other, items: [{ type: "TASK", title: "Elsewhere" }] });
  const mixed = await call("change_items", { items: [one, `${other}-1`], priority: "LOW" });
  assert.match(mixed.text, /several projects.*Nothing was changed/);
});

test("an assistant reads the pull requests of an item", async (t) => {
  const { call, project, workspaceId } = await atWork(t);
  await call("create_items", { project, items: [{ type: "TASK", title: "Coupon" }] });
  const item = await prisma.workItem.findFirstOrThrow({ where: { workspaceId } });
  const { id: repositoryId } = await prisma.repository.create({
    data: { workspaceId, name: "shop", externalId: "acme/shop", url: "https://github.com/acme/shop" },
  });
  const day = new Date("2026-12-30T10:00:00Z");
  for (const [number, state, closedAt] of [[7, "MERGED", day], [8, "DRAFT", null]] as const) {
    await prisma.pullRequest.create({
      data: {
        workspaceId,
        repositoryId,
        number,
        title: "Keep the coupon",
        state,
        authorName: "lee",
        url: `https://github.com/acme/shop/pull/${number}`,
        openedAt: day,
        closedAt,
        changedAt: day,
        workItemLinks: { create: { workItemId: item.id, workspaceId } },
      },
    });
  }

  const { text } = await call("get_item", { item: `${project}-1` });
  assert.match(text, /Pull requests:\n- #8 .*\(open, still a draft\), opened by lee on 2026-12-30: https/);
  assert.match(text, /- #7 Keep the coupon \(merged on 2026-12-30\), opened by lee/);
});

test("only the given fields change, and null clears one", async (t) => {
  const { call, project } = await atWork(t);
  await call("create_items", {
    project,
    items: [{ type: "TASK", title: "One", description: "Keep me", story_points: 5, assignee: "me" }],
  });
  const item = `${project}-1`;

  const changed = await call("update_item", { item, priority: "HIGH", assignee: null });
  assert.match(changed.text, /HIGH \| 5 points \| unassigned/);
  assert.match((await call("get_item", { item })).text, /Keep me/);
  assert.match((await call("find_items", { priority: "HIGH", text: "keep" })).text, /"One"/);
  assert.match((await call("find_items", { assignee: "me" })).text, /No item matches/);

  assert.match((await call("update_item", { item, type: "BUG" })).text, new RegExp(`${project}-1 BUG "One"`));
  const refused = await call("update_item", { item, type: "FEATURE" });
  assert.equal(refused.isError, true);
  assert.match(refused.text, /must have an EPIC parent/);
});

test("a key reaches its own workspace and nothing else", async (t) => {
  const { call, project, person, workspaceOf, keyFor, connect, ada } = await atWork(t);
  await call("create_items", { project, items: [{ type: "TASK", title: "Secret plan" }] });

  const mallory = await person("Mallory");
  const theirs = await connect(await keyFor(mallory, await workspaceOf(mallory)));
  assert.match((await theirs.call("get_item", { item: `${project}-1` })).text, /no item/);
  assert.match((await theirs.call("get_project_status", { project })).text, /no project/);
  assert.match((await theirs.call("find_items", { text: "secret" })).text, /No item matches/);
  assert.doesNotMatch((await theirs.call("get_workspace")).text, /Ada/);

  // Not even another workspace of the same person.
  const other = await connect(await keyFor(ada, await workspaceOf(ada)));
  assert.match((await other.call("get_item", { item: `${project}-1` })).text, /no item/);
});

test("an assistant can do no more than the person: a viewer only reads", async (t) => {
  const { call, project, person, join, workspaceId, keyFor, connect } = await atWork(t);
  await call("create_items", { project, items: [{ type: "TASK", title: "One" }] });
  const viewer = await person("Vera");
  await join(workspaceId, viewer.id, "VIEWER");
  const reading = await connect(await keyFor(viewer, workspaceId));

  assert.match((await reading.call("get_project_status", { project })).text, /"One"/);
  const item = `${project}-1`;
  const attempts: [string, object][] = [
    ["create_project", { name: "Mine" }],
    ["create_items", { project, items: [{ type: "TASK", title: "Two" }] }],
    ["update_item", { item, title: "Changed" }],
    ["move_item", { item, state: "In Progress" }],
    ["change_items", { items: [item], priority: "HIGH" }],
    ["move_to_project", { item, project }],
    ["add_comment", { item, text: "Hello" }],
    ["leave_note", { project, text: "Hello" }],
    ["release_version", { project, version: "v1" }],
    ["propose_decision", { title: "a", context: "b", decision: "c", consequences: "d" }],
  ];
  for (const [tool, input] of attempts) {
    const { text, isError } = await reading.call(tool, input);
    assert.equal(isError, true, tool);
    assert.match(text, /can only look/, tool);
  }
  assert.match((await call("find_items", {})).text, /^- [^\n]*"One" \| Backlog[^\n]*$/);
});

test("nobody can hold a connection open to wait for changes", async (t) => {
  const { address, key } = await atWork(t);
  const method = "subscriptions/listen";
  const response = await fetch(`${address}/mcp`, {
    method: "POST",
    signal: AbortSignal.timeout(5_000),
    headers: {
      authorization: `Bearer ${key}`,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": "2026-07-28",
      "mcp-method": method,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method,
      params: {
        notifications: { toolsListChanged: true },
        _meta: {
          "io.modelcontextprotocol/protocolVersion": "2026-07-28",
          "io.modelcontextprotocol/clientCapabilities": {},
        },
      },
    }),
  });
  // Reading to the end would time out if the connection stayed open.
  assert.match(await response.text(), /"error"/);
});

test("without a working key there is nothing here, and a deleted key stops at once", async (t) => {
  const { app, ada, key, call } = await atWork(t);
  const ask = (headers: Record<string, string>, method: "GET" | "POST" | "DELETE" = "POST") =>
    app.inject({
      method,
      url: "/mcp",
      headers: { accept: "application/json, text/event-stream", ...headers },
      ...(method === "POST" && { payload: { jsonrpc: "2.0", id: 1, method: "tools/list" } }),
    });
  const withKey = { authorization: `Bearer ${key}` };

  for (const authorization of ["", "Bearer", "Bearer nonsense", `Bearer ${ada.accessToken}`, `Basic ${key}`]) {
    const refused = await ask({ authorization });
    assert.equal(refused.statusCode, 401, authorization.slice(0, 12));
    // Only who brought a token hears that it was wrong.
    const broughtOne = /^Bearer ./.test(authorization);
    assert.equal(
      refused.headers["www-authenticate"],
      broughtOne ? 'Bearer error="invalid_token"' : "Bearer",
    );
  }
  assert.equal((await ask({ ...withKey, origin: "https://evil.example" })).statusCode, 403);
  assert.equal((await ask(withKey, "GET")).statusCode, 405);
  assert.equal((await ask(withKey, "DELETE")).statusCode, 405);
  assert.equal((await ask(withKey)).statusCode, 200);

  await prisma.accessKey.deleteMany({ where: { userId: ada.id } });
  assert.equal((await ask(withKey)).statusCode, 401);
  await assert.rejects(call("get_workspace"));
});

test("a description is only replaced by someone who read it", async (t) => {
  const { call, project } = await atWork(t);
  await call("create_items", {
    project,
    items: [{ type: "TASK", title: "One", description: "Written by a person" }],
  });
  const item = `${project}-1`;
  const versionIn = (text: string) => /description_version (?:is now )?([\w-]+)/.exec(text)![1]!;

  const blind = await call("update_item", { item, description: "From memory", priority: "HIGH" });
  assert.equal(blind.isError, true);
  assert.match(blind.text, /may not have read.*get_item/);
  const untouched = (await call("get_item", { item })).text;
  assert.match(untouched, /Written by a person/);
  assert.doesNotMatch(untouched, /HIGH/);

  const read = versionIn(untouched);
  const changed = await call("update_item", {
    item,
    description: "Written by a person, and more",
    description_version: read,
  });
  assert.equal(changed.isError, false);

  // The old version no longer counts, the one in the answer does.
  const stale = await call("update_item", { item, description: "Late", description_version: read });
  assert.match(stale.text, /changed after you read it/);
  const next = await call("update_item", {
    item,
    description: null,
    description_version: versionIn(changed.text),
  });
  assert.equal(next.isError, false);

  // Nothing to lose, nothing to read first.
  assert.equal((await call("update_item", { item, description: "Fresh" })).isError, false);
});

test("the history says what was done through an assistant", async (t) => {
  const { app, call, project, workspaceId, ada } = await atWork(t);
  await call("create_items", { project, items: [{ type: "TASK", title: "One" }] });
  const item = `${project}-1`;
  await call("update_item", { item, title: "Two" });
  await call("move_item", { item, state: "In Progress" });

  const { id } = await prisma.workItem.findFirstOrThrow({ where: { workspaceId } });
  const { data } = (
    await app.inject({
      url: `/api/workspaces/${workspaceId}/work-items/${id}/history`,
      headers: { authorization: `Bearer ${ada.accessToken}` },
    })
  ).json();
  assert.deepEqual(
    data.map(({ metadataJson }: { metadataJson: string }) => JSON.parse(metadataJson)),
    [
      { via: "assistant" },
      { changes: [{ field: "title", from: "One", to: "Two" }], via: "assistant" },
      { via: "assistant" },
    ],
  );
});

test("the assistant is told what nobody left a trace on", async (t) => {
  const { call, project } = await atWork(t);
  await call("create_items", {
    project,
    items: [{ type: "TASK", title: "Left with a note" }, { type: "TASK", title: "Only moved" }],
  });
  await call("move_item", { item: `${project}-1`, state: "In Progress" });
  await call("add_comment", { item: `${project}-1`, text: "Next: fix Safari" });
  await call("move_item", { item: `${project}-2`, state: "In Progress" });

  const today = new Date().toISOString().slice(0, 10);
  const { text: since } = await call("get_project_status", { project, changes_since: today });
  assert.match(since, new RegExp(`What happened since ${today}, newest first:\\n- ${project}-2 "Only moved", moved from Backlog to In Progress by Ada Lovelace through an assistant on ${today}`));
  assert.match(since, new RegExp(`- ${project}-1, ${project}-2, created by Ada Lovelace through an assistant`));
  const { text: later } = await call("get_project_status", { project, changes_since: "2999-01-01" });
  assert.match(later, /What happened since 2999-01-01, newest first:\nNothing\.\n/);
  assert.equal((await call("get_project_status", { project, changes_since: "yesterday" })).isError, true);

  const { text } = await call("get_project_status", { project });
  const [noted, silent] = [text.indexOf('"Left with a note"'), text.indexOf('"Only moved"')];
  assert.ok(noted < silent, text);
  assert.match(text.slice(noted, silent), /Last note, Ada Lovelace through an assistant on \S+: Next: fix Safari/);
  assert.match(text.slice(silent), /^[^\n]*\n {2}No note, no commit, and no edit since .*ask/);
});

test("an assistant writes down a release and reads what waits for the next", async (t) => {
  const { app, call, project, ada, workspaceId } = await atWork(t);
  const release = (version: string) => call("release_version", { project, version });
  const add = (...items: object[]) => call("create_items", { project, items: items.map((item) => ({ type: "TASK", ...item })) });
  const status = async () => (await call("get_project_status", { project })).text;
  await add({ title: "Login" });
  const early = await release("v1");
  assert.deepEqual([early.isError, /Nothing in \w+ was finished yet/.test(early.text)], [true, true], early.text);
  assert.doesNotMatch(await status(), /release/i);

  await add({ title: "Logout", state: "Done" });
  const made = await release(" v1 ");
  assert.equal(made.text, `Released Checkout v1 with 1 item:\n- ${project}-2 "Logout"`);
  assert.match(await status(), /Last release: "v1" on \S+ by Ada Lovelace through an assistant, 1 item\. Finished and not released yet:\nNothing\./);

  await call("move_item", { item: `${project}-1`, state: "Done" });
  assert.match(await status(), new RegExp(`not released yet:\\n- ${project}-1 "Login"`));
  assert.match((await release("v1")).text, /has a release "v1" already/);
  assert.equal((await release("x".repeat(51))).isError, true);

  // The person sees it with the others of the workspace, and whose assistant it was.
  const { data } = (
    await app.inject({
      method: "GET",
      url: `/api/workspaces/${workspaceId}/project-releases`,
      headers: { authorization: `Bearer ${ada.accessToken}` },
    })
  ).json();
  assert.equal(data.length, 1);
  const { name, projectName, itemCount, by, byAssistant } = data[0];
  assert.deepEqual([name, projectName, itemCount, by, byAssistant], ["v1", "Checkout", 1, "Ada Lovelace", true]);
});

test("the note one assistant leaves is the first thing the next one reads", async (t) => {
  const { call, project } = await atWork(t);
  await call("create_items", { project, items: [{ type: "TASK", title: "Go on" }] });
  const left = await call("leave_note", { project, text: "Login works.\nNext: logout." });
  assert.match(left.text, /Then ask that as well, in a comment with needs_answer/);

  const { text } = await call("get_project_status", { project });
  assert.match(text, /Where it was left, written by Ada Lovelace through an assistant on \S+:\nLogin works\.\nNext: logout\./);
  assert.ok(text.indexOf("Next: logout.") < text.indexOf("In progress, the one"), text);

  await call("move_item", { item: `${project}-1`, state: "In Progress" });
  assert.match((await call("get_project_status", { project })).text, /Work went on after this note/);
  const missing = await call("leave_note", { project: "Nope", text: "Hello" });
  assert.equal(missing.isError, true);
});

test("an assistant writes ideas down apart from work, and makes them work when told", async (t) => {
  const { call, project } = await atWork(t);
  await call("create_items", {
    project,
    items: [
      { type: "TASK", title: "Store the attempt" },
      { type: "TASK", title: "Dark mode", description: "Like the editor", idea: true },
    ],
  });
  const [work, idea] = [`${project}-1`, `${project}-2`];
  const status = async () => (await call("get_project_status", { project })).text;

  assert.match(await status(), /0 of 1 items done, 0 in progress, 1 not started/);
  assert.match(await status(), new RegExp(`Ideas[^\\n]*\\n- ${idea} "Dark mode": Like the editor`));
  assert.match((await call("find_items", { state: "idea" })).text, new RegExp(`^- ${idea} .* Idea`));
  assert.doesNotMatch((await call("find_items", { state: "Backlog" })).text, /Dark mode/);
  assert.match((await call("get_item", { item: idea })).text, /Can move to: Backlog, In Progress, Won't Do/);

  // Backlog is where an idea waits, so this is a decision and not "already there".
  assert.match((await call("move_item", { item: idea, state: "Backlog" })).text, /^Moved .* Backlog/);
  assert.match(await status(), /0 of 2 items done/);

  assert.match((await call("move_item", { item: work, state: "Idea" })).text, /^Put with the ideas: .* Idea/);
  await call("move_item", { item: idea, state: "In Progress" });
  const refused = await call("move_item", { item: idea, state: "Idea" });
  assert.equal(refused.isError, true);
  assert.match(refused.text, /In Progress already/);
});

test("an assistant sees the review column where there is one, and moves work through it", async (t) => {
  const { call, project, workspaceId } = await atWork(t);
  const item = `${project}-1`;
  await call("create_items", { project, items: [{ type: "TASK", title: "Fix the coupon" }] });
  await call("move_item", { item, state: "In Progress" });
  assert.match((await call("move_item", { item, state: "In Review" })).text, /There is no state "In Review"/);

  const { id } = await prisma.workflow.findFirstOrThrow({ where: { workspaceId, isDefault: true } });
  await new PrismaWorkflowRepository(prisma).addReviewState(id);

  assert.match((await call("get_workspace")).text, /Backlog, In Progress, In Review, Done/);
  assert.match((await call("move_item", { item, state: "in review" })).text, /^Moved .* In Review/);
  assert.match((await call("get_project_status", { project })).text, new RegExp(`- ${item} .*In Review since`));
  assert.match((await call("get_item", { item })).text, /Can move to: In Progress, Done, Won't Do/);
  assert.match((await call("move_item", { item, state: "Done" })).text, /^Moved .* Done/);

  // A move to Done goes the short way; only naming In Review brings work there.
  const others = ["Two", "Three"].map((title) => ({ type: "TASK", title }));
  await call("create_items", { project, items: others });
  await call("move_item", { item: `${project}-2`, state: "Done" });
  await call("change_items", { items: [`${project}-3`], state: "Done" });
  for (const number of [2, 3]) {
    const { text } = await call("get_item", { item: `${project}-${number}` });
    assert.match(text, /\| Done/);
    assert.doesNotMatch(text, /In Review/);
  }
});

test("an assistant sets, reads and removes a due date", async (t) => {
  const { call, project } = await atWork(t);
  const item = `${project}-1`;
  const made = await call("create_items", {
    project,
    items: [{ type: "TASK", title: "Send the invoice", due_date: "2026-12-31" }],
  });
  assert.match(made.text, /due 2026-12-31/);
  assert.match((await call("get_item", { item })).text, /due 2026-12-31/);
  assert.match((await call("get_project_status", { project })).text, /Send the invoice.*due 2026-12-31/);

  assert.match((await call("update_item", { item, due_date: "2027-01-01" })).text, /due 2027-01-01/);
  for (const due_date of ["2026-02-30", "2026-13-01", "0000-01-01", "next week"]) {
    assert.equal((await call("update_item", { item, due_date })).isError, true, due_date);
  }
  assert.match((await call("get_item", { item })).text, /due 2027-01-01/);
  assert.match(
    (await call("get_project_status", { project, changes_since: "2020-01-01" })).text,
    /due date from 2026-12-31 to 2027-01-01/,
  );

  assert.doesNotMatch((await call("update_item", { item, due_date: null })).text, /due /);
});

test("an assistant records what an item waits for, and is told while it still holds", async (t) => {
  const { call, project } = await atWork(t);
  const [page, endpoint] = [`${project}-1`, `${project}-2`];
  await call("create_items", {
    project,
    items: [
      { type: "TASK", title: "Print the invoice" },
      { type: "TASK", title: "Write the endpoint" },
    ],
  });

  const set = await call("set_blocker", { item: page, blocked_by: endpoint });
  assert.match(set.text, new RegExp(`^Changed ${page} .*blocked by ${endpoint}`));
  assert.match((await call("set_blocker", { item: page, blocked_by: endpoint })).text, /^Nothing to change/);
  const circle = await call("set_blocker", { item: endpoint, blocked_by: page });
  assert.equal(circle.isError, true);
  assert.match(circle.text, /wait for ever/);
  assert.equal((await call("set_blocker", { item: page, blocked_by: `${project}-99` })).isError, true);

  assert.match((await call("get_item", { item: page })).text, new RegExp(`Blocked by, until each is done:\\n- ${endpoint} `));
  assert.match((await call("get_item", { item: endpoint })).text, new RegExp(`These wait for it:\\n- ${page} `));
  const status = async () => (await call("get_project_status", { project })).text;
  assert.match(await status(), new RegExp(`- ${page} .*blocked by ${endpoint}`));
  assert.match(await status(), new RegExp(`"Print the invoice", blocked by ${endpoint} Write the endpoint by Ada`));

  await call("move_item", { item: endpoint, state: "In Progress" });
  await call("move_item", { item: endpoint, state: "Done" });
  assert.doesNotMatch((await call("find_items", { text: "invoice" })).text, /blocked by/);
  assert.match((await call("get_item", { item: page })).text, new RegExp(`Blocked by.*\\n- ${endpoint} .*Done`));

  await call("set_blocker", { item: page, blocked_by: endpoint, blocked: false });
  assert.doesNotMatch((await call("get_item", { item: page })).text, /Blocked by/);
  assert.match(await status(), new RegExp(`no longer blocked by ${endpoint}`));
});

test("an assistant hears when an epic has nothing left to do in it", async (t) => {
  const { call, project } = await atWork(t);
  await call("create_items", {
    project,
    items: [
      { type: "EPIC", title: "Billing", ref: "b" },
      { type: "TASK", title: "One", parent: "b" },
      { type: "TASK", title: "Two", parent: "b" },
      { type: "TASK", title: "Later", parent: "b", idea: true },
    ],
  });
  const [epic, one, two] = [1, 2, 3].map((number) => `${project}-${number}`);
  const told = new RegExp(`Everything in ${epic} "Billing" is done, but ${epic} itself is in Backlog\\.`);
  const move = async (item: string | undefined, state: string) => (await call("move_item", { item, state })).text;

  assert.doesNotMatch(await move(one, "Done"), told);
  assert.doesNotMatch(await move(two, "In Progress"), told);
  assert.match(await move(two, "Done"), told, "an idea does not keep it open");
  assert.doesNotMatch(await move(epic, "Done"), told);

  // Several at once, and what is decided against is over as well.
  await move(epic, "In Progress");
  await move(one, "In Progress");
  await move(two, "In Progress");
  await move(two, "Won't Do");
  const { text } = await call("change_items", { items: [one], state: "Done" });
  assert.match(text, new RegExp(`Everything in ${epic} "Billing" is done, but ${epic} itself is in In Progress\\.`));
});

test("an assistant says whose an item was when it gives it to somebody else", async (t) => {
  const { call, project, person, join, workspaceId } = await atWork(t);
  await join(workspaceId, (await person("Zed")).id, "DEVELOPER");
  await call("create_items", { project, items: [{ type: "TASK", title: "One", assignee: "Zed" }] });
  const give = async (assignee: string | null) => (await call("update_item", { item: `${project}-1`, assignee })).text;
  assert.match(await give("me"), /Until now it was assigned to Zed\./);
  assert.doesNotMatch(await give("Zed"), /Until now/);
  assert.doesNotMatch(await give("Zed"), /Until now/);
  assert.match(await give(null), /unassigned\nUntil now it was assigned to Zed\./);

  await give("Zed");
  const several = await call("change_items", { items: [`${project}-1`], assignee: "me" });
  assert.match(several.text, /^- Changed .* Ada Lovelace \(until now Zed\)$/);
});

test("an assistant finds what nobody has, and gives nothing to a viewer", async (t) => {
  const { call, project, person, join, workspaceId } = await atWork(t);
  const viewer = await person("Vera");
  await join(workspaceId, viewer.id, "VIEWER");
  await call("create_items", {
    project,
    items: [{ type: "TASK", title: "Mine", assignee: "me" }, { type: "TASK", title: "Free" }],
  });
  const free = (await call("find_items", { assignee: "Nobody" })).text;
  assert.match(free, /"Free"/);
  assert.doesNotMatch(free, /"Mine"/);

  const given = await call("update_item", { item: `${project}-2`, assignee: "Vera" });
  assert.deepEqual([given.isError, /viewer can only look/.test(given.text)], [true, true], given.text);
  assert.match((await call("find_items", { assignee: "nobody" })).text, /"Free"/);
});

test("an assistant moves an item to another project and reads it by the key it had", async (t) => {
  const { call, project } = await atWork(t);
  await call("create_project", { name: "Garden" });
  await call("create_items", {
    project,
    items: [
      { ref: "e", type: "EPIC", title: "Payments" },
      { type: "TASK", title: "Store the attempt", parent: "e" },
      { type: "BUG", title: "Pump stops at night" },
    ],
  });
  const old = `${project}-3`;

  const moved = await call("move_to_project", { item: old, project: "garden" });
  assert.equal(moved.isError, false, moved.text);
  const now = /It is now (\S+-1) BUG "Pump stops at night"/.exec(moved.text)?.[1];
  assert.ok(now, moved.text);
  assert.match((await call("move_to_project", { item: old, project: "Garden" })).text, /^Nothing to change/);

  const read = (await call("get_item", { item: old })).text;
  assert.match(read, new RegExp(`^${now} .*\\nIt was ${old} before it moved to another project\\. Use ${now} now\\.`));
  assert.doesNotMatch((await call("get_item", { item: now })).text, /before it moved/);
  assert.match((await call("add_comment", { item: old, text: "Seen again." })).text, new RegExp(now));
  assert.match(
    (await call("get_project_status", { project: "Garden" })).text,
    new RegExp(`project from Checkout \\(${old}\\) to Garden \\(${now}\\) by Ada Lovelace through`),
  );
  const both = await call("change_items", { items: [old, now], priority: "HIGH" });
  assert.equal(both.text.match(/Changed/g)?.length, 1, both.text);

  const tied = await call("move_to_project", { item: `${project}-2`, project: "Garden" });
  assert.deepEqual([tied.isError, /belongs to another item/.test(tied.text)], [true, true], tied.text);
  assert.equal((await call("move_to_project", { item: now, project: "Nowhere" })).isError, true);
});

test("a project is filled from code that exists: built, half built and left", async (t) => {
  const { client, call, project, workspaceId, person, join, keyFor, connect } = await atWork(t);
  const empty = (await call("get_project_status", { project })).text;
  assert.match(empty, /No work is recorded yet\. .*offer to fill .*wait for a yes before you add anything/);
  // Told at once as well: not everyone reads the status of an empty project first.
  assert.match(client.getInstructions() ?? "", /from code that exists, show the person the list first and wait for a yes/);
  const { messages } = await client.getPrompt({ name: "fill_from_repository", arguments: { project } });
  assert.match((messages[0]!.content as { text: string }).text, /wait for a yes before you add anything/);

  const eve = await person("Eve");
  await join(workspaceId, eve.id, "VIEWER");
  const viewer = await connect(await keyFor(eve, workspaceId));
  assert.doesNotMatch((await viewer.call("get_project_status", { project })).text, /offer to fill/);

  const items = [
    { ref: "accounts", type: "EPIC", title: "Accounts", state: "Done" },
    { type: "TASK", title: "Sign up", parent: "accounts", state: "Done" },
    { type: "TASK", title: "Sign in", parent: "accounts", state: "done" },
    { type: "TASK", title: "Reset the password", state: "In Progress" },
    { type: "TASK", title: "Delete an account" },
    { type: "TASK", title: "Sign in with GitHub", idea: true },
  ];
  const made = await call("create_items", { project, items });
  assert.equal(made.isError, false, made.text);
  assert.match(made.text, new RegExp(`Created ${project}-2 TASK "Sign up" \\| Done`));

  await call("add_comment", { item: `${project}-4`, text: "The mail is sent. Left: the form." });
  await call("leave_note", { project, text: "Accounts work. Next: the reset form." });
  const status = (await call("get_project_status", { project })).text;
  assert.match(status, /2 of 4 items done, 1 in progress, 1 not started/);
  assert.match(status, /Accounts: 2 of 2 done/);
  assert.match(status, /Last note, .*: The mail is sent/);
  assert.doesNotMatch(status, /offer to fill|Nobody recorded/);
  assert.match(status, new RegExp(`${project}-1, ${project}-2, ${project}-3, created as Done by Ada Lovelace through an assistant`));
  assert.match(status, new RegExp(`${project}-4 "Reset the password", created as In Progress by`));

  // Asked again after more was built: nothing twice, and it says where each one stands.
  const again = await call("create_items", { project, items });
  assert.match(again.text, new RegExp(`"Sign up": it is already here as ${project}-2, in Done\\.`));
  assert.match(again.text, new RegExp(`"Sign in with GitHub": it is already here as ${project}-6, an idea\\.`));

  const refused = await call("create_items", {
    project,
    items: [
      { type: "TASK", title: "One", state: "Shipped" },
      { type: "TASK", title: "Two", state: "Done", idea: true },
    ],
  });
  assert.equal(refused.isError, true);
  assert.match(refused.text, /"One": There is no state "Shipped"\. The states are Backlog, In Progress, Done\./);
  assert.match(refused.text, /"Two": This cannot be put with the ideas: it is in Done already/);
});

test("an assistant's question waits for the person until the answer is there", async (t) => {
  const { call, project } = await atWork(t);
  await call("create_items", { project, items: [{ type: "TASK", title: "Refunds" }] });
  const item = `${project}-1`;
  const waits = async () => /to answer on \S+ Refunds: Cash or card\?/.test((await call("get_workspace")).text);

  const asked = await call("add_comment", { item, text: "Cash or\ncard?", needs_answer: true });
  assert.match(asked.text, /waits for the person/);
  assert.ok(await waits());
  assert.match((await call("get_item", { item })).text, /\(waits for an answer\): Cash or/);

  // Its own progress is no answer. What the person told it is.
  await call("add_comment", { item, text: "Went on with the form." });
  assert.ok(await waits());
  await call("add_comment", { item, text: "Ada says: card.", is_answer: true });
  assert.ok(!(await waits()));
  assert.doesNotMatch((await call("get_item", { item })).text, /waits for an answer/);
});

test("an assistant can say that nobody will do an item, and why", async (t) => {
  const { call, project, workspaceId } = await atWork(t);
  await call("create_items", { project, items: [{ type: "TASK", title: "Fax" }, { type: "TASK", title: "Mail" }] });
  const item = `${project}-1`;
  assert.match((await call("get_item", { item })).text, /Can move to: In Progress, Won't Do\n/);

  const moved = await call("move_item", { item, state: "won’t do", reason: "Nobody has a fax." });
  assert.equal(moved.isError, false, moved.text);
  assert.match(moved.text, /Won't Do/);
  const read = (await call("get_item", { item })).text;
  assert.match(read, /Can move to: Backlog\n/);
  assert.match(read, /through .*: Nobody has a fax\./);
  assert.match((await call("get_workspace")).text, /0 of 1 done/);

  assert.match((await call("move_item", { item, state: "Won't Do" })).text, /Already there/);
  assert.equal((await call("move_item", { item, state: "Backlog", reason: "One shop has." })).isError, false);
  const mail = `${project}-2`;
  await call("move_item", { item: mail, state: "In Progress" });
  await call("move_item", { item: mail, state: "Done" });
  const refused = await call("move_item", { item: mail, state: "Won't Do" });
  assert.ok(refused.isError);
  assert.match(refused.text, /is in Done already/);

  // What was finished in the last weeks is told with the day.
  const finished = async () => (await call("get_project_status", { project })).text.split("Finished in the last 30 days, newest first:\n")[1]!;
  await prisma.workItem.updateMany({ where: { workspaceId, title: "Mail" }, data: { createdAt: new Date("2026-01-01") } });
  assert.match(await finished(), new RegExp(`^\\W*${mail} "Mail" on \\d{4}-\\d\\d-\\d\\d`));
});

test("an assistant reads the commits that name no item", async (t) => {
  const { call, project, workspaceId } = await atWork(t);
  const status = async () => (await call("get_project_status", { project })).text;
  assert.doesNotMatch(await status(), /name no item/);

  const repository = await prisma.repository.create({
    data: { workspaceId, name: "shop", externalId: randomBytes(6).toString("hex"), url: "https://github.com/x/shop" },
  });
  await prisma.commit.create({
    data: {
      workspaceId,
      repositoryId: repository.id,
      externalId: "abcdef1234567890",
      message: "tune the threshold\n\nMore words",
      authorName: "Lee",
      authorEmail: "lee-private@example.test",
      committedAt: new Date(),
      url: "https://github.com/x/shop/commit/1",
    },
  });
  assert.match(await status(), /No repository belongs to this project yet/);

  const { id: projectId } = await prisma.project.findFirstOrThrow({ where: { workspaceId, key: project } });
  await prisma.repository.update({ where: { id: repository.id }, data: { projectId } });
  const text = await status();
  assert.match(text, /Commits that name no item, newest first.*\n.*abcdef1 by Lee on .*: tune the threshold\n/);
  assert.doesNotMatch(text, /No repository belongs|lee-private/);
});

test("an assistant reads and sets what comes next", async (t) => {
  const { call, project } = await atWork(t);
  await call("create_items", {
    project,
    items: [
      { type: "TASK", title: "Burning", priority: "URGENT" },
      { type: "TASK", title: "Tidy up", priority: "LOW" },
    ],
  });
  const status = async () => (await call("get_project_status", { project })).text;
  assert.match(await status(), /Not started, most urgent first:\n- \S+ TASK "Burning"/);

  const key = /(\S+) TASK "Tidy up"/.exec(await status())![1]!;
  assert.match((await call("update_item", { item: key, do_next: true })).text, /"Tidy up" \| Backlog \| do next/);
  const chosen = await status();
  assert.match(chosen, /First what somebody chose .*\n- \S+ TASK "Tidy up".*do next.*\n- \S+ TASK "Burning"/);
  assert.match(chosen, /chosen to be done next by Ada Lovelace through/);

  await call("move_item", { item: key, state: "In Progress" });
  assert.doesNotMatch(await status(), /\| do next/);
  const refused = await call("update_item", { item: key, do_next: true });
  assert.match(refused.text, /cannot be done next: it is in In Progress already/);
});

test("an assistant writes what a project is about, but not over an unread text", async (t) => {
  const { call, project } = await atWork(t);
  const status = async () => (await call("get_project_status", { project })).text;
  assert.doesNotMatch(await status(), /About this project/);

  const first = await call("describe_project", { project, description: "Bills for a shop.\n\nStart: npm run dev" });
  assert.match(first.text, /^Described /);
  const read = await status();
  assert.match(read, /About this project \(description_version \S+\):\nBills for a shop\.\n\nStart: npm run dev\n/);
  assert.match((await call("get_workspace", {})).text, /Bills for a shop\. Start: npm run dev/);

  assert.match((await call("describe_project", { project, description: "Mine" })).text, /has a description already/);
  const version = /description_version (\S+)\)/.exec(read)![1]!;
  const next = { project, description: "Bills. Runs on Render.", description_version: version };
  assert.match((await call("describe_project", next)).text, /^Described /);
  assert.match(
    (await call("describe_project", { ...next, description: "Late" })).text,
    /changed after you read it/,
  );
  assert.match(await status(), /\nBills\. Runs on Render\.\n/);
});
