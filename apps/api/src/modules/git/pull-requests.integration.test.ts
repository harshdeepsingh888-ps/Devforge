import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import test, { type TestContext } from "node:test";

import { prisma } from "../../infrastructure/database/prisma.js";
import { InMemoryPullRequestRepository } from "./repositories/memory/in-memory-pull-request.repository.js";
import { PrismaPullRequestRepository } from "./repositories/prisma/prisma-pull-request.repository.js";
import { PrismaItemThreadRepository } from "../traceability/prisma-item-thread.repository.js";
import { setupItem } from "../work-management/item.test-support.js";
import type { PullRequestRepository } from "./repositories/pull-request.repository.js";
import { deriveWebhookSecret } from "./webhooks/github-signature.js";

const SECRET = "a-webhook-secret-only-used-by-this-test-file";
const REPOSITORY = { id: 4242, full_name: "acme/shop", default_branch: "main" };
const at = (minute: number) => `2026-12-31T10:${String(minute).padStart(2, "0")}:00Z`;

const inPrisma = () => ({ itemThreadRepository: new PrismaItemThreadRepository(prisma) });
const inMemory = (): { pullRequestRepository: PullRequestRepository } => ({
  pullRequestRepository: new InMemoryPullRequestRepository(),
});

/** A connected repository, and pull requests reported and signed the way GitHub does it. */
async function setup(t: TestContext, options: Parameters<typeof setupItem>[1]) {
  const world = await setupItem(t, { webhookMasterSecret: SECRET, ...options });
  const { app, send, workspaceId, projectId, item } = world;
  const repositoryId = (
    await send("POST", `/${workspaceId}/repositories`, {
      name: "shop",
      externalId: "acme/shop",
      url: "https://github.com/acme/shop",
    })
  ).body.data.id as string;

  const pull = (changes: object = {}) => ({
    number: 7,
    title: `Keep the coupon (${item.key})`,
    state: "open",
    draft: false,
    html_url: "https://github.com/acme/shop/pull/7",
    user: { login: "lee" },
    head: { ref: "keep-coupon" },
    body: null,
    created_at: at(0),
    updated_at: at(0),
    closed_at: null,
    merged_at: null,
    ...changes,
  });
  const deliver = async (pullRequest: unknown, repository: object = REPOSITORY) => {
    const body = JSON.stringify({ action: "edited", repository, pull_request: pullRequest });
    const signature = createHmac("sha256", deriveWebhookSecret(SECRET, repositoryId))
      .update(body)
      .digest("hex");
    const response = await app.inject({
      method: "POST",
      url: `/api/webhooks/github/${repositoryId}`,
      headers: {
        "content-type": "application/json",
        "x-github-event": "pull_request",
        "x-hub-signature-256": `sha256=${signature}`,
      },
      payload: body,
    });
    return { status: response.statusCode, body: response.json() };
  };
  const report = async (changes?: object) => {
    const { status, body } = await deliver(pull(changes));
    assert.equal(status, 200, JSON.stringify(body));
    return body.data.handled as boolean;
  };
  const threadOf = async (id: string = item.id) =>
    (await send("GET", `/${workspaceId}/work-items/${id}/thread`)).body.data;
  const addItem = async (title: string) =>
    (await send("POST", `/${workspaceId}/projects/${projectId}/work-items`, { type: "TASK", title }))
      .body.data;

  return { ...world, repositoryId, pull, deliver, report, threadOf, addItem };
}

for (const [store, options] of [["database", inPrisma], ["memory", inMemory]] as const) {
  test(`a pull request shows on the item it names, as it is now (${store})`, async (t) => {
    const { report, threadOf, addItem, read, history } = await setup(t, options());
    const untouched = await read();

    assert.equal(await report({ draft: true }), true);
    const { pullRequests: [drafted], pullRequestCount } = await threadOf();
    assert.equal(pullRequestCount, 1);
    assert.deepEqual(
      { ...drafted, id: "" },
      {
        id: "",
        number: 7,
        title: drafted.title,
        state: "DRAFT",
        authorName: "lee",
        url: "https://github.com/acme/shop/pull/7",
        openedAt: "2026-12-31T10:00:00.000Z",
        closedAt: null,
      },
    );

    await report({ updated_at: at(1) });
    assert.equal((await threadOf()).pullRequests[0].state, "OPEN");
    await report({ state: "closed", merged_at: at(5), closed_at: at(5), updated_at: at(5) });
    // Sent before the merge, but arriving after it.
    assert.equal(await report({ title: "Old", updated_at: at(2) }), false);
    const [merged] = (await threadOf()).pullRequests;
    assert.deepEqual(
      [merged.id, merged.state, merged.closedAt, merged.title],
      [drafted.id, "MERGED", "2026-12-31T10:05:00.000Z", drafted.title],
    );

    // Another title, and it is about another item.
    const other = await addItem("Receipts");
    await report({ title: `Receipts, ${other.key}`, updated_at: at(6) });
    assert.deepEqual((await threadOf()).pullRequests, []);
    assert.equal((await threadOf(other.id)).pullRequestCount, 1);

    // Nothing here moves an item, not even "closes".
    await report({ number: 8, title: "Closes", updated_at: at(7), merged_at: at(7) });
    const now = await read();
    assert.equal(now.workflowStateId, untouched.workflowStateId);
    assert.equal((await history()).length, 1);
  });
}

test("a branch or a description names an item too, a template's comment does not", async (t) => {
  const { report, threadOf, item, addItem } = await setup(t, inPrisma());
  const second = await addItem("Second");
  const third = await addItem("Third");

  await report({
    title: "Work",
    head: { ref: `lee/${item.key.toLowerCase()}-keep-coupon` },
    body: `Needs ${second.key}.\n<!-- Name the item, such as ${third.key} -->\nThanks`,
  });
  assert.deepEqual(
    [
      (await threadOf()).pullRequestCount,
      (await threadOf(second.id)).pullRequestCount,
      (await threadOf(third.id)).pullRequestCount,
    ],
    [1, 1, 0],
  );
});

test("only the newest are listed, and all are counted", async (t) => {
  const { report, threadOf } = await setup(t, inPrisma());
  for (let number = 1; number <= 12; number++) await report({ number, created_at: at(number) });

  const { pullRequests, pullRequestCount } = await threadOf();
  assert.equal(pullRequestCount, 12);
  assert.deepEqual(pullRequests.map((one: { number: number }) => one.number), [12, 11, 10, 9, 8, 7, 6, 5, 4, 3]);
});

test("two reports of a new pull request at the same moment make one", async (t) => {
  const { report, threadOf, repositoryId } = await setup(t, inPrisma());
  await Promise.all([report(), report({ updated_at: at(3), title: "Later" }), report({ updated_at: at(1) })]);

  const stored = await prisma.pullRequest.findMany({ where: { repositoryId } });
  assert.deepEqual(stored.map(({ title }) => title), ["Later"]);
  assert.equal((await threadOf()).pullRequestCount, 0);
});

test("what is not a pull request of this repository is refused", async (t) => {
  const { deliver, pull, threadOf } = await setup(t, inPrisma());

  for (const odd of [
    undefined,
    [],
    pull({ number: "7" }),
    pull({ number: 0 }),
    pull({ number: 2 ** 31 }),
    pull({ updated_at: "yesterday" }),
    pull({ html_url: "javascript:alert(1)" }),
    pull({ html_url: `https://github.com/${"x".repeat(600)}` }),
    pull({ html_url: "https://github.com.example.test/pull/7" }),
  ]) {
    assert.equal((await deliver(odd)).status, 400, JSON.stringify(odd));
  }
  assert.equal((await deliver(pull(), { id: 1, full_name: "someone/else" })).status, 422);
  assert.equal((await threadOf()).pullRequestCount, 0);

  // A deleted account and a very long title are still a pull request.
  assert.equal((await deliver(pull({ user: null, title: `${pull().title}${"x".repeat(5_000)}` }))).status, 200);
  const [stored] = (await threadOf()).pullRequests;
  assert.equal(stored.authorName, "");
  assert.equal(stored.title.length, 300);
});

test("a pull request stays inside its workspace, and goes with its item or repository", async (t) => {
  const ours = await setup(t, inPrisma());
  const theirs = await setup(t, inPrisma());
  assert.equal(ours.item.key, theirs.item.key);
  await ours.report();

  assert.equal((await ours.threadOf()).pullRequestCount, 1);
  assert.equal((await theirs.threadOf()).pullRequestCount, 0);
  const threads = new PrismaItemThreadRepository(prisma);
  assert.equal((await threads.findByWorkItem(theirs.workspaceId, ours.item.id)).pullRequestCount, 0);

  const { repositoryId, workspaceId } = ours;
  await prisma.workItem.delete({ where: { id: ours.item.id } });
  assert.equal(await prisma.pullRequestWorkItemLink.count({ where: { workspaceId } }), 0);
  assert.equal(await prisma.pullRequest.count({ where: { repositoryId } }), 1);
  assert.equal((await ours.send("DELETE", `/${workspaceId}/repositories/${repositoryId}`)).status, 204);
  assert.equal(await prisma.pullRequest.count({ where: { repositoryId } }), 0);
});

for (const store of ["database", "memory"] as const) {
  test(`when a pull request changed last is known for its repository only (${store})`, async (t) => {
    const { workspaceId, repositoryId } = await setup(t, inPrisma());
    const repository: PullRequestRepository =
      store === "database" ? new PrismaPullRequestRepository(prisma) : new InMemoryPullRequestRepository();
    await repository.save(
      {
        id: randomUUID(),
        workspaceId,
        repositoryId,
        number: 7,
        title: "Work",
        state: "OPEN",
        authorName: "lee",
        url: "https://github.com/acme/shop/pull/7",
        openedAt: "2026-12-31T10:00:00.000Z",
        closedAt: null,
        changedAt: "2026-12-31T10:05:00.000Z",
      },
      [],
    );

    const known = await repository.findChangeTimes(repositoryId, [7, 8]);
    assert.deepEqual([...known], [[7, "2026-12-31T10:05:00.000Z"]]);
    assert.equal((await repository.findChangeTimes("another", [7])).size, 0);
    assert.equal((await repository.findChangeTimes(repositoryId, [])).size, 0);
  });
}
