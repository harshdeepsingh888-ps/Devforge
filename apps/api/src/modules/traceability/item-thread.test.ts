import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

import { buildDemoStack } from "../demo/demo.test-support.js";

/** Two demo workspaces with the full story in them, and a way to ask for a thread. */
async function setUp() {
  const stack = buildDemoStack();
  const mine = await stack.demoService.start();
  const theirs = await stack.demoService.start();

  const itemIn = async (workspaceId: string, title: string): Promise<string> => {
    const items = await stack.workItemRepository.findByWorkspace(workspaceId);
    return items.find((item) => item.title.startsWith(title))!.id;
  };
  const ask = (workspaceId: string, itemId: string, token?: string) =>
    stack.app.inject({
      method: "GET",
      url: `/api/workspaces/${workspaceId}/work-items/${itemId}/thread`,
      ...(token && { headers: { authorization: `Bearer ${token}` } }),
    });

  return { ...stack, mine, theirs, itemIn, ask };
}

test("thread: a finished bug shows its decision, its failed and fixed builds, and its releases", async (t) => {
  const { app, mine, itemIn, ask } = await setUp();
  t.after(() => app.close());

  const response = await ask(
    mine.workspaceId,
    await itemIn(mine.workspaceId, "Double-clicking"),
    mine.accessToken,
  );
  assert.equal(response.statusCode, 200);

  const { decisions, commits, commitCount } = response.json().data;
  assert.equal(commitCount, 2);
  assert.equal(decisions[0].title, "Send an idempotency key with every payment");
  assert.equal(decisions[0].status, "ACCEPTED");

  // Newest first: the fix that shipped, then the attempt that failed.
  assert.equal(commits[0].builds[0].status, "SUCCESS");
  assert.deepEqual(
    commits[0].builds[0].deployments.map((d: { environment: string }) => d.environment),
    ["PROD", "STAGING"],
  );
  assert.equal(commits[1].builds[0].status, "FAILED");
  assert.deepEqual(commits[1].builds[0].deployments, []);

  assert.doesNotMatch(response.body, /@/, "no email address is given out");
});

test("thread: an item with nothing linked answers with empty lists", async (t) => {
  const { app, mine, itemIn, ask } = await setUp();
  t.after(() => app.close());

  const response = await ask(
    mine.workspaceId,
    await itemIn(mine.workspaceId, "Email the receipt"),
    mine.accessToken,
  );
  assert.deepEqual(response.json().data, {
    decisions: [],
    pullRequests: [],
    pullRequestCount: 0,
    commits: [],
    commitCount: 0,
  });
});

test("thread: outsiders, other workspaces' items and missing items are refused", async (t) => {
  const { app, mine, theirs, itemIn, ask } = await setUp();
  t.after(() => app.close());

  const own = await itemIn(mine.workspaceId, "Double-clicking");
  const foreign = await itemIn(theirs.workspaceId, "Double-clicking");

  assert.equal((await ask(mine.workspaceId, own)).statusCode, 401);
  assert.equal((await ask(mine.workspaceId, own, theirs.accessToken)).statusCode, 404);
  // Someone else's item, asked for through my own workspace.
  assert.equal((await ask(mine.workspaceId, foreign, mine.accessToken)).statusCode, 404);
  assert.equal((await ask(mine.workspaceId, randomUUID(), mine.accessToken)).statusCode, 404);
});
