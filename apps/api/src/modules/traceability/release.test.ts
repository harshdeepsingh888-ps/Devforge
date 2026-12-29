import assert from "node:assert/strict";
import test from "node:test";

import type { ProductionRelease } from "../cicd/delivery-metrics.js";
import { buildDemoStack } from "../demo/demo.test-support.js";
import {
  RELEASE_LIMIT,
  describeReleases,
  type ReleasedCommitRepository,
} from "./release.js";

const HOUR = 60 * 60 * 1000;

test("releases: the demo shows what shipped, for which work, and how long it took", async (t) => {
  const { app, demoService } = buildDemoStack();
  t.after(() => app.close());
  const mine = await demoService.start();
  const theirs = await demoService.start();

  const get = (path: string, token?: string) =>
    app.inject({
      method: "GET",
      url: `/api/workspaces/${mine.workspaceId}/${path}`,
      ...(token && { headers: { authorization: `Bearer ${token}` } }),
    });

  const response = await get("releases", mine.accessToken);
  assert.equal(response.statusCode, 200);
  const releases = response.json().data;

  // Newest first, and only what reached production.
  assert.deepEqual(
    releases.map((release: { commit: { message: string } }) => release.commit.message),
    [
      "Disable Pay while a request is in flight, and fix the retry test",
      "Add an email step before payment",
    ],
  );
  assert.equal(releases[0].isFirst, true);
  assert.equal(releases[0].leadTimeMs, 4 * HOUR);
  assert.match(releases[0].commit.workItems[0].title, /^Double-clicking/);
  assert.equal(releases[0].commit.workItems[0].projectId, mine.projectId);
  assert.doesNotMatch(response.body, /@/, "no email address is given out");

  // The list and the numbers above it are the same releases.
  const metrics = (await get("delivery-metrics", mine.accessToken)).json().data;
  assert.equal(metrics.deployments, releases.length);
  assert.equal(
    metrics.medianLeadTimeMs,
    (releases[0].leadTimeMs + releases[1].leadTimeMs) / 2,
  );

  // Two days back leaves out the older one.
  assert.equal((await get("releases?days=2", mine.accessToken)).json().data.length, 1);

  assert.equal((await get("releases")).statusCode, 401);
  assert.equal((await get("releases", theirs.accessToken)).statusCode, 404);
  for (const query of ["?days=0", "?days=366", "?days=x", "?day=7"]) {
    assert.equal((await get(`releases${query}`, mine.accessToken)).statusCode, 400, query);
  }
});

const everyCommit: ReleasedCommitRepository = {
  findByIds: async (_workspaceId, ids) =>
    ids
      .filter((id) => id !== "gone")
      .map((id) => ({ id, sha: id, message: id, authorName: "Ada", url: "", workItems: [] })),
};

const at = (hour: number): string => new Date(hour * HOUR).toISOString();
const release = (
  id: string,
  commitId: string,
  committed: number,
  deployed: number,
  first = deployed,
): ProductionRelease => ({
  id,
  commitId,
  committedAt: at(committed),
  deployedAt: at(deployed),
  firstDeployedAt: at(first),
});

test("releases: a repeat and a commit dated in the future have no lead time", async () => {
  const found = await describeReleases(
    "ws",
    [
      release("1", "a", 1, 3),
      release("2", "future", 9, 4),
      release("3", "gone", 1, 5),
      release("4", "a", 1, 6, 3),
    ],
    everyCommit,
  );

  assert.deepEqual(
    found.map(({ id, isFirst, leadTimeMs }) => [id, isFirst, leadTimeMs]),
    [
      ["4", false, null],
      ["2", true, null],
      ["1", true, 2 * HOUR],
    ],
  );
});

test("releases: only the newest ones are listed, and none asks the database for nothing", async () => {
  const many = Array.from({ length: RELEASE_LIMIT + 5 }, (_, index) =>
    release(String(index), `c${index}`, 0, index + 1),
  );
  const found = await describeReleases("ws", many, everyCommit);
  assert.equal(found.length, RELEASE_LIMIT);
  assert.equal(found[0]!.id, String(RELEASE_LIMIT + 4));

  const refuses: ReleasedCommitRepository = {
    findByIds: async () => assert.fail("should not be asked"),
  };
  assert.deepEqual(await describeReleases("ws", [], refuses), []);
});
