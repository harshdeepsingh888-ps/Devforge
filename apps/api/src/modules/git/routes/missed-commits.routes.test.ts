import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test, { type TestContext } from "node:test";

import { buildApp } from "../../../app.js";
import { InMemoryWorkspaceRepository } from "../../workspaces/repositories/memory/in-memory-workspace.repository.js";
import { InMemoryUserRepository } from "../../auth/repositories/memory/in-memory-user.repository.js";
import { JwtAccessTokenService } from "../../auth/security/jwt.service.js";
import { GithubUnavailableError, RepositoryNotPublicError } from "../git.errors.js";
import type { PushedCommit, ReportedPullRequest } from "../git.types.js";
import type { CommitSource } from "../github/commit-source.js";
import { InMemoryCommitRepository } from "../repositories/memory/in-memory-commit.repository.js";
import { InMemoryGitLinkRepository } from "../repositories/memory/in-memory-git-link.repository.js";
import { InMemoryRepositoryRepository } from "../repositories/memory/in-memory-repository.repository.js";
import { GitService, type CaughtUp } from "../services/git.service.js";

const tokenService = new JwtAccessTokenService({
  secret: "a-signing-secret-only-used-by-this-test-file",
  issuer: "devforge",
  audience: "devforge-api",
  expiresInSeconds: 900,
});

const commit = (number: number, message = `work ${number}`): PushedCommit => ({
  externalId: number.toString(16).padStart(40, "0"),
  message,
  authorName: "Priya",
  authorEmail: "priya@example.test",
  committedAt: new Date(Date.UTC(2026, 11, 30, 0, 0, number)).toISOString(),
  url: `https://github.com/acme/shop/commit/${number}`,
});

const pull = (number: number, changes: Partial<ReportedPullRequest> = {}): ReportedPullRequest => ({
  number,
  title: `change ${number}`,
  state: "OPEN",
  authorName: "lee",
  url: `https://github.com/acme/shop/pull/${number}`,
  branch: "work",
  body: "",
  openedAt: "2026-12-01T00:00:00.000Z",
  closedAt: null,
  changedAt: new Date(Date.now() + 60_000).toISOString(),
  ...changes,
});

/** GitHub with these commits, newest first, in pages of 100. */
class FakeGithub implements CommitSource {
  commits: PushedCommit[] = [];
  pullRequests: ReportedPullRequest[] = [];
  failure: Error | null = null;
  asked: Array<{ externalId: string; since: Date; page: number }> = [];

  async listCommits(externalId: string, since: Date, page: number) {
    this.asked.push({ externalId, since, page });
    if (this.failure) throw this.failure;
    const commits = this.commits.slice((page - 1) * 100, page * 100);
    return { commits, isLastPage: commits.length < 100 };
  }

  async listPullRequests() {
    if (this.failure) throw this.failure;
    return this.pullRequests;
  }
}

async function setup(t: TestContext) {
  const github = new FakeGithub();
  const workspaceRepository = new InMemoryWorkspaceRepository();
  const app = buildApp({
    workspaceRepository,
    serverOptions: { logger: false },
    accessTokenService: tokenService,
    userRepository: new InMemoryUserRepository(),
    webhookMasterSecret: "a-master-secret-only-used-by-this-test-file",
    commitSource: github,
  });
  t.after(() => app.close());

  const as = async (userId: string) => {
    const token = await tokenService.issue({ userId, sessionId: `s-${userId}` });
    return (method: "GET" | "POST", path: string, payload?: object) =>
      app.inject({
        method,
        url: `/api/workspaces${path}`,
        headers: { authorization: `Bearer ${token}` },
        ...(payload && { payload }),
      });
  };
  const owner = await as("owner");
  const workspaceId: string = (await owner("POST", "", { name: "Acme" })).json().data.id;
  for (const role of ["DEVELOPER", "VIEWER"] as const) {
    await workspaceRepository.addMember({ workspaceId, userId: role, role });
  }
  const repositories = `/${workspaceId}/repositories`;
  const { id, createdAt } = (
    await owner("POST", repositories, {
      name: "acme/shop",
      externalId: "acme/shop",
      url: "https://github.com/acme/shop",
    })
  ).json().data;

  const { path, secret } = (await owner("GET", `${repositories}/${id}/webhook`)).json().data;
  const push = (commits: PushedCommit[]) => {
    const payload = JSON.stringify({
      repository: { id: 1, full_name: "acme/shop" },
      commits: commits.map(({ externalId, committedAt, message, url }) => ({
        id: externalId,
        timestamp: committedAt,
        message,
        url,
      })),
    });
    return app.inject({
      method: "POST",
      url: path,
      headers: {
        "content-type": "application/json",
        "x-github-event": "push",
        "x-hub-signature-256": `sha256=${createHmac("sha256", secret).update(payload).digest("hex")}`,
      },
      payload,
    });
  };

  return { as, owner, github, workspaceId, repositories, createdAt, push, check: `${repositories}/${id}/missed-commits` };
}

test("missed commits are added once, and linked to the item they name", async (t) => {
  const { owner, github, workspaceId, repositories, createdAt, push, check } = await setup(t);
  const { data: project } = (
    await owner("POST", `/${workspaceId}/projects`, { name: "Shop" })
  ).json();
  const { data: item } = (
    await owner("POST", `/${workspaceId}/projects/${project.id}/work-items`, { type: "BUG", title: "Coupon" })
  ).json();
  assert.ok(item?.key, "the item needs a key");

  assert.equal((await push([commit(1)])).statusCode, 200);
  const heardAt = (await owner("GET", repositories)).json().data.repositories[0].lastDeliveryAt;
  github.commits = [commit(3, `fix it (${item.key})`), commit(2), commit(1)];

  const first = await owner("POST", check);
  assert.equal(first.statusCode, 200);
  assert.deepEqual(first.json().data, { newCommits: 2, pullRequests: 0 });
  assert.equal(github.asked[0]!.externalId, "acme/shop");
  assert.equal(github.asked[0]!.since.toISOString(), createdAt);

  const [listed] = (await owner("GET", repositories)).json().data.repositories;
  assert.equal(listed.commitCount, 3);
  // GitHub did not reach the webhook, so nothing may claim that it did.
  assert.equal(listed.lastDeliveryAt, heardAt);
  const thread = await owner("GET", `/${workspaceId}/work-items/${item.id}/thread`);
  assert.ok(thread.body.includes(commit(3).externalId), thread.body.slice(0, 200));

  assert.deepEqual((await owner("POST", check)).json().data, { newCommits: 0, pullRequests: 0 });
  // The push may still arrive afterwards.
  assert.equal((await push([commit(3)])).statusCode, 200);
  assert.equal((await owner("GET", repositories)).json().data.repositories[0].commitCount, 3);
});

test("missed pull requests show on their item, and only what changed counts", async (t) => {
  const { owner, github, workspaceId, push, check } = await setup(t);
  const { data: project } = (
    await owner("POST", `/${workspaceId}/projects`, { name: "Shop" })
  ).json();
  const { data: item } = (
    await owner("POST", `/${workspaceId}/projects/${project.id}/work-items`, { type: "BUG", title: "Coupon" })
  ).json();
  const ask = async () => (await owner("POST", check)).json().data.pullRequests;
  const shown = async () =>
    (await owner("GET", `/${workspaceId}/work-items/${item.id}/thread`))
      .json()
      .data.pullRequests.map((one: { number: number; state: string }) => [one.number, one.state]);
  await push([commit(1)]);

  const first = pull(1, { title: `Coupon (${item.key})` });
  // The last change to it was before the repository was connected.
  const old = pull(2, { title: item.key, changedAt: "2026-12-01T00:00:00.000Z" });
  github.pullRequests = [first, old, pull(3, { branch: `lee/${item.key.toLowerCase()}-x` }), pull(4)];
  assert.equal(await ask(), 2);
  assert.deepEqual(await shown(), [[3, "OPEN"], [1, "OPEN"]]);
  assert.equal(await ask(), 0);

  const later = new Date(Date.parse(first.changedAt) + 1_000).toISOString();
  github.pullRequests = [
    { ...first, state: "MERGED", closedAt: later, changedAt: later },
    ...github.pullRequests.slice(1),
  ];
  assert.equal(await ask(), 1);
  assert.deepEqual(await shown(), [[3, "OPEN"], [1, "MERGED"]]);
});

test("commits are kept when the list of pull requests does not come", async (t) => {
  const { owner, github, repositories, push, check } = await setup(t);
  await push([commit(1)]);
  github.commits = [commit(2), commit(1)];
  github.listPullRequests = async () => {
    throw new GithubUnavailableError();
  };

  assert.equal((await owner("POST", check)).statusCode, 503);
  assert.equal((await owner("GET", repositories)).json().data.repositories[0].commitCount, 2);
});

test("it reads on while pages bring something new, but not without end", async (t) => {
  const { owner, github, push, check } = await setup(t);
  await push([commit(1)]);
  github.commits = Array.from({ length: 500 }, (_, index) => commit(500 - index));

  assert.deepEqual((await owner("POST", check)).json().data, { newCommits: 300, pullRequests: 0 });
  assert.deepEqual(github.asked.map(({ page }) => page), [1, 2, 3]);

  github.asked = [];
  assert.deepEqual((await owner("POST", check)).json().data, { newCommits: 0, pullRequests: 0 });
  assert.equal(github.asked.length, 1);
});

test("a repository GitHub never reached is not filled with a stranger's commits", async (t) => {
  const { owner, github, check } = await setup(t);
  github.commits = [commit(1)];
  const refused = await owner("POST", check);
  assert.equal(refused.statusCode, 409);
  assert.equal(refused.json().message, "Set up the webhook on GitHub first.");
  assert.equal(github.asked.length, 0);
});

test("only members who may write can ask, and only for their own repository", async (t) => {
  const { as, github, push, check } = await setup(t);
  await push([commit(1)]);
  assert.equal((await (await as("VIEWER"))("POST", check)).statusCode, 403);
  assert.equal((await (await as("stranger"))("POST", check)).statusCode, 404);

  const stranger = await as("stranger");
  const { id } = (await stranger("POST", "", { name: "Other" })).json().data;
  const elsewhere = check.replace(/^\/[^/]+/, `/${id}`);
  assert.equal((await stranger("POST", elsewhere)).statusCode, 404);
  assert.equal(github.asked.length, 0);

  assert.equal((await (await as("DEVELOPER"))("POST", check)).statusCode, 200);
});

test("people are told why it did not work, and one workspace cannot ask without end", async (t) => {
  const { owner, github, push, check } = await setup(t);
  await push([commit(1)]);

  github.failure = new RepositoryNotPublicError();
  const hidden = await owner("POST", check);
  assert.equal(hidden.statusCode, 409);
  assert.match(hidden.json().message, /may be private/);

  github.failure = new GithubUnavailableError();
  assert.equal((await owner("POST", check)).statusCode, 503);

  github.failure = null;
  for (let asked = 2; asked < 8; asked++) {
    assert.equal((await owner("POST", check)).statusCode, 200);
  }
  const tooMany = await owner("POST", check);
  assert.equal(tooMany.statusCode, 503);
  assert.match(tooMany.json().message, /many times in the last hour/);
  assert.equal(github.asked.length, 8);
});

test("at the start every reached repository catches up, and one failure stops only itself", async () => {
  const github = new FakeGithub();
  const repositories = new InMemoryRepositoryRepository();
  const commits = new InMemoryCommitRepository();
  const service = new GitService(
    repositories,
    commits,
    new InMemoryGitLinkRepository(),
    undefined,
    undefined,
    github,
  );
  const connect = async (externalId: string, reachedAt?: string) => {
    const { id } = await service.createRepository({
      workspaceId: "w",
      name: externalId,
      externalId,
      url: "https://github.com/a/b",
    });
    if (reachedAt) await repositories.recordDelivery(id, new Date(reachedAt));
    return id;
  };
  const older = await connect("acme/older", "2026-12-01");
  const newer = await connect("acme/newer", "2026-12-02");
  await connect("acme/never");
  await connect("northwind-shop", "2026-12-03");
  github.commits = [commit(1)];

  const run = async () => {
    const results: Array<[string, CaughtUp | string]> = [];
    await service.fetchMissedCommitsEverywhere((id, result) =>
      results.push([id, result instanceof Error ? result.name : result]),
    );
    return results;
  };
  assert.deepEqual(await run(), [
    [newer, { newCommits: 1, pullRequests: 0 }],
    [older, { newCommits: 1, pullRequests: 0 }],
  ]);

  github.failure = new RepositoryNotPublicError();
  assert.equal((await run()).length, 2);
  github.failure = new GithubUnavailableError();
  assert.deepEqual(await run(), [[newer, "GithubUnavailableError"]]);
});
