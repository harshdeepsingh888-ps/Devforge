import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test, { type TestContext } from "node:test";

import { prisma } from "../../infrastructure/database/prisma.js";
import { deriveWebhookSecret } from "../git/webhooks/github-signature.js";
import { setupItem } from "./item.test-support.js";
import { InMemoryWorkItemRepository } from "./repositories/memory/in-memory-work-item.repository.js";
import type { WorkItem } from "./work-management.types.js";

const SECRET = "a-webhook-secret-only-used-by-this-test-file";

async function setup(t: TestContext, options: Parameters<typeof setupItem>[1] = {}) {
  const world = await setupItem(t, options);
  const { send, workspaceId, projectId, item } = world;
  const w = `/${workspaceId}`;
  const other = (await send("POST", `${w}/projects`, { name: "App" })).body.data as { id: string; key: string };
  const make = async (title: string, extra: object = {}, project = projectId): Promise<WorkItem> => {
    const { status, body } = await send("POST", `${w}/projects/${project}/work-items`, {
      type: "TASK",
      title,
      ...extra,
    });
    assert.equal(status, 201, JSON.stringify(body));
    return body.data;
  };
  const move = (id: string, to: string) => send("POST", `${w}/work-items/${id}/project`, { projectId: to });
  const refs = async (...keys: string[]) =>
    (await send("GET", `${w}/item-refs?keys=${keys.join(",")}`)).body.data as { id: string; key: string; projectId: string }[];
  return { ...world, w, item: item as WorkItem, other, make, move, refs };
}

test("an item goes to another project with all it has, and its former key finds it", async (t) => {
  const { w, item, other, make, move, refs, send, history, projectId } = await setup(t);
  await make("There already", {}, other.id);
  await send("POST", `${w}/work-items/${item.id}/comments`, { content: "Keep me" });

  const { status, body } = await move(item.id, other.id);
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(body.data.key, `${other.key}-2`);
  assert.equal(body.data.projectId, other.id);
  assert.equal(body.data.workflowStateId, item.workflowStateId);
  assert.ok(body.data.updatedAt > item.updatedAt);

  const idsIn = async (project: string) =>
    (await send("GET", `${w}/projects/${project}/work-items`)).body.data.map(({ id }: WorkItem) => id);
  assert.deepEqual(await idsIn(projectId), []);
  assert.ok((await idsIn(other.id)).includes(item.id));
  assert.equal((await send("GET", `${w}/work-items/${item.id}/comments`)).body.data.length, 1);

  // Under the key that was asked for: a text is searched for that one.
  assert.deepEqual(await refs(item.key, `${other.key}-2`), [
    { id: item.id, key: `${other.key}-2`, title: item.title, projectId: other.id },
    { id: item.id, key: item.key, title: item.title, projectId: other.id },
  ]);
  const changes = (await history()).flatMap(({ metadataJson }) => JSON.parse(metadataJson ?? "{}").changes ?? []);
  assert.deepEqual(changes, [{ field: "project", from: `Shop (${item.key})`, to: `App (${other.key}-2)` }]);

  const found = (await send("GET", `${w}/search?text=${item.key}`)).body.data;
  assert.match(JSON.stringify(found), new RegExp(item.id));

  // The number is not given out again.
  assert.notEqual((await make("Newer")).key, item.key);
});

test("there and back again: every key it had finds it, and none is used twice", async (t) => {
  const { item, other, projectId, move, refs } = await setup(t);
  assert.equal((await move(item.id, projectId)).body.data.key, item.key, "it is there already");
  const keys = [item.key];
  for (const project of [other.id, projectId, other.id]) {
    keys.push((await move(item.id, project)).body.data.key);
  }
  assert.equal(new Set(keys).size, 4);
  const found = await refs(...keys);
  assert.deepEqual(found.map(({ key }) => key).sort(), [...keys].sort());
  assert.ok(found.every(({ id, projectId: at }) => id === item.id && at === other.id));
});

test("what only works inside one project keeps an item there, and says what to do", async (t) => {
  const { w, other, make, move, send, workspaceId, projectId } = await setup(t);
  const epic = await make("Epic", { type: "EPIC" });
  const child = await make("Child", { parentId: epic.id });
  const [waiting, blocker, released] = [await make("Waiting"), await make("Blocker"), await make("Released")];
  await send("POST", `${w}/work-items/${waiting.id}/blockers`, { blockerId: blocker.id });
  await prisma.projectRelease.create({
    data: { workspaceId, projectId, name: "v1", items: { create: { workItemId: released.id } } },
  });
  const decided = await make("Decided");
  const adr = (await send("POST", `${w}/adrs`, { projectId, title: "One", context: "a", decision: "b", consequences: "c" })).body.data;
  await prisma.adrWorkItemLink.create({ data: { workspaceId, adrId: adr.id, workItemId: decided.id } });

  for (const [item, reason] of [
    [child, /belongs to another item/],
    [epic, /items in it/],
    [waiting, /waits for/],
    [blocker, /waits for/],
    [released, /part of a release/],
    [decided, /decision/],
  ] as const) {
    const { status, body } = await move(item.id, other.id);
    assert.deepEqual([status, body.error], [409, "WORK_ITEM_TIED_TO_PROJECT"], item.title);
    assert.match(body.message, reason);
    assert.equal((await send("GET", `${w}/work-items/${item.id}`)).body.data.key, item.key);
  }
  // A refusal uses up no number.
  assert.equal((await make("First there", {}, other.id)).key, `${other.key}-1`);

  await send("DELETE", `${w}/work-items/${waiting.id}/blockers/${blocker.id}`);
  assert.equal((await move(waiting.id, other.id)).status, 200);
});

test("only to an open project of the same workspace", async (t) => {
  const { w, item, other, move, send } = await setup(t);
  const theirs = await setupItem(t);
  assert.deepEqual(
    [(await move(item.id, theirs.projectId)).status, (await move(item.id, "nothing")).status],
    [404, 404],
  );
  assert.equal((await move(theirs.item.id, other.id)).status, 404);
  assert.equal((await send("PATCH", `${w}/projects/${other.id}/status`, { status: "ARCHIVED" })).status, 200);
  assert.deepEqual([(await move(item.id, other.id)).status, (await move(item.id, other.id)).body.error], [409, "PROJECT_ARCHIVED"]);
});

test("a board with other states does not take it", async (t) => {
  const { item, other, make, move, read } = await setup(t);
  const there = await make("There already", {}, other.id);
  const { workspaceId } = await read();
  const workflow = await prisma.workflow.create({ data: { workspaceId, name: "Own" } });
  await prisma.workItem.update({ where: { id: there.id }, data: { workflowId: workflow.id } });
  const { status, body } = await move(item.id, other.id);
  assert.equal(status, 409);
  assert.match(body.message, /different states/);
});

test("an item whose states belong to its project alone stays, as it would be deleted with it", async (t) => {
  const { item, other, projectId, move, read } = await setup(t);
  const { workflowId } = await read();
  await prisma.workflow.update({ where: { id: workflowId }, data: { projectId } });
  const { status, body } = await move(item.id, other.id);
  assert.equal(status, 409);
  assert.match(body.message, /different states/);

  await prisma.workflow.update({ where: { id: workflowId }, data: { projectId: other.id } });
  assert.equal((await move(item.id, other.id)).status, 200);
});

test("an item that starts to wait while it moves is never in two projects", async (t) => {
  const { w, other, make, move, send } = await setup(t);
  for (let round = 0; round < 8; round += 1) {
    const [a, b] = [await make(`A${round}`), await make(`B${round}`)];
    const [moved] = await Promise.all([
      move(a.id, other.id),
      send("POST", `${w}/work-items/${a.id}/blockers`, { blockerId: b.id }),
    ]);
    const stored = await prisma.workItem.findUniqueOrThrow({ where: { id: a.id }, include: { blockers: true } });
    assert.equal(stored.projectId === other.id, moved.status === 200);
    assert.ok(stored.projectId !== other.id || stored.blockers.length === 0, `round ${round}`);
  }
});

test("two moves in opposite directions do not wait for each other", async (t) => {
  const { other, projectId, make, move } = await setup(t);
  const [here, there] = [await make("Here"), await make("There", {}, other.id)];
  const statuses = await Promise.all([move(here.id, other.id), move(there.id, projectId)]);
  assert.deepEqual(statuses.map(({ status }) => status), [200, 200]);
});

test("commits and pull requests that name the former key still reach it", async (t) => {
  const { app, w, item, other, move, send, refs } = await setup(t, { webhookMasterSecret: SECRET });
  const repository = { id: 1, full_name: "acme/shop", default_branch: "main", html_url: "https://github.com/acme/shop" };
  const repositoryId = (
    await send("POST", `${w}/repositories`, { name: "shop", externalId: "acme/shop", url: repository.html_url })
  ).body.data.id as string;
  const deliver = async (event: string, content: object) => {
    const body = JSON.stringify({ repository, ...content });
    const response = await app.inject({
      method: "POST",
      url: `/api/webhooks/github/${repositoryId}`,
      headers: {
        "content-type": "application/json",
        "x-github-event": event,
        "x-hub-signature-256": `sha256=${createHmac("sha256", deriveWebhookSecret(SECRET, repositoryId)).update(body).digest("hex")}`,
      },
      payload: body,
    });
    assert.equal(response.statusCode, 200, response.body);
  };
  const report = (minute: number, title: string) =>
    deliver("pull_request", {
      action: "edited",
      pull_request: {
        number: 7,
        title,
        state: "open",
        draft: false,
        html_url: "https://github.com/acme/shop/pull/7",
        user: { login: "lee" },
        head: { ref: "keep-coupon" },
        body: null,
        created_at: "2026-12-31T10:00:00Z",
        updated_at: `2026-12-31T10:0${minute}:00Z`,
        closed_at: null,
        merged_at: null,
      },
    });
  const thread = async () => (await send("GET", `${w}/work-items/${item.id}/thread`)).body.data;

  await report(0, `Keep the coupon (${item.key})`);
  assert.equal((await thread()).pullRequestCount, 1);
  const { key } = (await move(item.id, other.id)).body.data;

  // A new report replaces the links, so it has to know the item by the key in the title.
  await report(1, `Keep the coupon, tested (${item.key})`);
  assert.equal((await thread()).pullRequestCount, 1);
  await report(2, `Keep the coupon (${item.key}, now ${key})`);
  assert.equal((await thread()).pullRequestCount, 1);

  await deliver("push", {
    ref: "refs/heads/main",
    commits: [
      {
        id: "a".repeat(40),
        message: `Keep the coupon (${item.key})`,
        timestamp: "2026-12-31T10:05:00Z",
        url: "https://github.com/acme/shop/commit/a",
        author: { name: "Lee", email: "lee@example.test" },
      },
    ],
  });
  assert.match(JSON.stringify(await thread()), /a{7}/);
  assert.equal((await refs(item.key)).length, 1);
});

test("without a database the former key finds it too", async () => {
  const items = new InMemoryWorkItemRepository();
  const base = { workspaceId: "w", type: "TASK", title: "One", workflowId: "f", reporterUserId: "u" } as const;
  const one = await items.create({ ...base, projectId: "p", projectKey: "SHO", number: 1 });
  const to = { projectId: "q", projectKey: "APP", number: 5 };
  const move = { workspaceId: "w", workItemId: one.id, fromProjectId: "p", to };
  assert.equal((await items.moveToProject(move))?.key, "APP-5");
  assert.equal(await items.moveToProject(move), null, "it is not there any more");
  const found = await items.findByKeys("w", ["SHO-1", "APP-5", "APP-6"]);
  assert.deepEqual([...found].map(([key, { id }]) => [key, id]), [["SHO-1", one.id], ["APP-5", one.id]]);
  assert.equal((await items.findByKeys("other", ["SHO-1"])).size, 0);
});

test("a release that is made while an item moves holds no item of another project", async (t) => {
  const { w, other, projectId, make, move, send } = await setup(t);
  const workflowId = (await make("Look")).workflowId;
  const { states } = (await send("GET", `${w}/workflows/${workflowId}`)).body.data;
  const idOf = (name: string) => states.find((state: { name: string }) => state.name === name).id;
  for (let round = 0; round < 8; round += 1) {
    const [stays, goes] = [await make(`Stays ${round}`), await make(`Goes ${round}`)];
    const done = await send("POST", `${w}/projects/${projectId}/work-items/change`, {
      itemIds: [stays.id, goes.id],
      change: { targetStateId: idOf("Done") },
    });
    assert.equal(done.status, 200, JSON.stringify(done.body));
    const [moved, released] = await Promise.all([
      move(goes.id, other.id),
      send("POST", `${w}/projects/${projectId}/releases`, { name: `v${round}` }),
    ]);
    assert.equal(released.status, 201, JSON.stringify(released.body));
    const inside = await prisma.projectReleaseItem.count({ where: { workItemId: goes.id } });
    assert.equal(inside, moved.status === 200 ? 0 : 1, `round ${round}`);
  }
});
