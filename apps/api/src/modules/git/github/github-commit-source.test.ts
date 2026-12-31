import assert from "node:assert/strict";
import test from "node:test";

import {
  GithubUnavailableError,
  RepositoryNotPublicError,
} from "../git.errors.js";
import { GithubCommitSource } from "./github-commit-source.js";

const SINCE = new Date("2026-12-01T00:00:00Z");
const COMMIT = {
  sha: "a".repeat(40),
  html_url: "https://github.com/acme/shop/commit/a",
  commit: {
    message: "fix the coupon (CR-42)",
    author: { name: "Priya", email: "priya@example.test", date: "2026-12-02T08:00:00Z" },
    committer: { name: "GitHub", email: "noreply@example.test", date: "2026-12-02T09:00:00Z" },
  },
};

/** A source whose GitHub gives these answers in turn, and the addresses it was asked. */
function answering(...answers: Array<Response | Error>) {
  const asked: URL[] = [];
  let now = Date.parse("2026-12-30T10:00:00Z");
  const source = new GithubCommitSource({
    now: () => now,
    fetch: async (input) => {
      asked.push(new URL(String(input)));
      const answer = answers.shift();
      if (!answer) throw new Error("GitHub was asked too often");
      if (answer instanceof Error) throw answer;
      return answer;
    },
  });
  return {
    asked,
    list: (externalId = "acme/shop") => source.listCommits(externalId, SINCE, 1),
    listPullRequests: (externalId = "acme/shop") => source.listPullRequests(externalId),
    pass: (minutes: number) => (now += minutes * 60_000),
    now: () => now,
  };
}

test("commits are read from GitHub's public address", async () => {
  const github = answering(Response.json([COMMIT, { ...COMMIT, commit: { ...COMMIT.commit, author: null } }]));
  const { commits, isLastPage } = await github.list();

  assert.equal(isLastPage, true);
  assert.deepEqual(commits[0], {
    externalId: "a".repeat(40),
    message: "fix the coupon (CR-42)",
    authorName: "Priya",
    authorEmail: "priya@example.test",
    committedAt: "2026-12-02T09:00:00.000Z",
    url: "https://github.com/acme/shop/commit/a",
  });
  assert.equal(commits[1]!.authorName, "");
  const [url] = github.asked;
  assert.equal(url!.origin + url!.pathname, "https://api.github.com/repos/acme/shop/commits");
  assert.equal(url!.searchParams.get("since"), "2026-12-01T00:00:00.000Z");
});

test("a full page may not be the last one", async () => {
  const github = answering(Response.json(Array(100).fill(COMMIT)));
  assert.equal((await github.list()).isLastPage, false);
});

test("pull requests are read as the webhook reports them, the last changed first", async () => {
  const entry = {
    number: 7,
    title: "Keep the coupon",
    state: "closed",
    draft: false,
    html_url: "https://github.com/acme/shop/pull/7",
    user: { login: "lee" },
    head: { ref: "cr-42-coupon" },
    body: null,
    created_at: "2026-12-02T08:00:00Z",
    updated_at: "2026-12-02T10:00:00Z",
    closed_at: "2026-12-02T09:00:00Z",
    merged_at: "2026-12-02T09:00:00Z",
  };
  // One that cannot be read does not keep the others away.
  const github = answering(Response.json([entry, null, { ...entry, html_url: "javascript:alert(1)" }]));

  assert.deepEqual(await github.listPullRequests(), [
    {
      number: 7,
      title: "Keep the coupon",
      state: "MERGED",
      authorName: "lee",
      url: "https://github.com/acme/shop/pull/7",
      branch: "cr-42-coupon",
      body: "",
      openedAt: "2026-12-02T08:00:00.000Z",
      closedAt: "2026-12-02T09:00:00.000Z",
      changedAt: "2026-12-02T10:00:00.000Z",
    },
  ]);
  const [url] = github.asked;
  assert.equal(url!.origin + url!.pathname, "https://api.github.com/repos/acme/shop/pulls");
  assert.equal(url!.search, "?state=all&sort=updated&direction=desc&per_page=100");
});

test("being told to wait counts for commits and pull requests together", async () => {
  const github = answering(new Response(null, { status: 429 }));
  await assert.rejects(github.listPullRequests(), GithubUnavailableError);
  await assert.rejects(github.list(), GithubUnavailableError);
  assert.equal(github.asked.length, 1);
});

test("nothing but owner/name ever becomes part of the address", async () => {
  const github = answering();
  for (const externalId of [
    "4242",
    "northwind-shop",
    "acme/..",
    "../user",
    "acme/shop/../../user",
    "acme/shop?x=1",
    "acme/shop#",
    "acme/%2e%2e",
    "acme/shop\n",
    "evil.test/acme/shop",
    "https://evil.test/a",
  ]) {
    await assert.rejects(github.list(externalId), RepositoryNotPublicError, externalId);
    await assert.rejects(github.listPullRequests(externalId), RepositoryNotPublicError, externalId);
  }
  assert.equal(github.asked.length, 0);
});

test("a private, deleted or renamed repository is told apart from a fault", async () => {
  for (const status of [404, 301]) {
    await assert.rejects(answering(new Response(null, { status })).list(), RepositoryNotPublicError);
  }
  // A repository without commits.
  assert.deepEqual(await answering(new Response(null, { status: 409 })).list(), {
    commits: [],
    isLastPage: true,
  });
});

test("no answer, or a strange one, is a fault that can be tried again", async () => {
  for (const answer of [
    new Error("timed out"),
    new Response("<html>", { status: 200 }),
    new Response(null, { status: 500 }),
    new Response(null, { status: 403 }),
    Response.json({ commits: [] }),
    Response.json([null]),
    Response.json([{ ...COMMIT, sha: "" }]),
    Response.json([{ ...COMMIT, commit: {} }]),
  ]) {
    await assert.rejects(answering(answer).list(), (error: Error) => {
      assert.ok(error instanceof GithubUnavailableError);
      assert.match(error.message, /Try again in a few minutes/);
      return true;
    });
  }
});

test("once GitHub says to wait, it is not asked again until then", async () => {
  const reset = Date.parse("2026-12-30T10:25:00Z") / 1000;
  const github = answering(
    new Response(null, {
      status: 403,
      headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(reset) },
    }),
    Response.json([]),
    new Response(null, { status: 429 }),
    new Response(null, { status: 429, headers: { "retry-after": "999999" } }),
  );

  await assert.rejects(github.list(), /Try again in 25 minutes/);
  github.pass(20);
  await assert.rejects(github.list(), /Try again in 5 minutes/);
  assert.equal(github.asked.length, 1);
  github.pass(5);
  assert.deepEqual((await github.list()).commits, []);

  await assert.rejects(github.list(), /Try again in a minute/);
  github.pass(1);
  await assert.rejects(github.list(), /Try again in 60 minutes/);
});
