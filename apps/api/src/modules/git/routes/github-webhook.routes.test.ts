import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test, { type TestContext } from "node:test";

import { buildApp } from "../../../app.js";
import { InMemoryWorkspaceRepository } from "../../workspaces/repositories/memory/in-memory-workspace.repository.js";
import { JwtAccessTokenService } from "../../auth/security/jwt.service.js";
import { InMemoryWorkItemRepository } from "../../work-management/repositories/memory/in-memory-work-item.repository.js";
import { InMemoryCommitRepository } from "../repositories/memory/in-memory-commit.repository.js";
import { InMemoryGitLinkRepository } from "../repositories/memory/in-memory-git-link.repository.js";
import { isValidGithubSignature } from "../webhooks/github-signature.js";
import { GITHUB_WEBHOOK_MAX_PER_MINUTE } from "./github-webhook.routes.js";
import { InMemoryUserRepository } from "../../auth/repositories/memory/in-memory-user.repository.js";

const tokenService = new JwtAccessTokenService({
  secret: "a-signing-secret-only-used-by-this-test-file",
  issuer: "devforge",
  audience: "devforge-api",
  expiresInSeconds: 900,
});

async function headerFor(userId: string) {
  const token = await tokenService.issue({ userId, sessionId: `s-${userId}` });
  return { authorization: `Bearer ${token}` };
}

const REPOSITORY = { id: 4242, full_name: "Acme/Shop" };

function commit(sha: string, message: string) {
  return {
    id: sha,
    message,
    timestamp: "2026-12-23T10:00:00+05:30",
    url: `https://github.com/acme/shop/commit/${sha}`,
    author: { name: "Ada", email: "ada@example.test", username: "ada" },
    distinct: true,
    added: [],
    removed: [],
    modified: ["src/cart.ts"],
  };
}

function push(...commits: unknown[]) {
  return { ref: "refs/heads/main", repository: REPOSITORY, commits };
}

async function setup(t: TestContext, webhookMasterSecret?: string) {
  const workItemRepository = new InMemoryWorkItemRepository();
  const commitRepository = new InMemoryCommitRepository();
  const gitLinkRepository = new InMemoryGitLinkRepository();
  const userRepository = new InMemoryUserRepository();
  const workspaceRepository = new InMemoryWorkspaceRepository();
  const app = buildApp({
    workspaceRepository,
    serverOptions: { logger: false },
    accessTokenService: tokenService,
    workItemRepository,
    commitRepository,
    gitLinkRepository,
    userRepository,
    webhookMasterSecret,
  });
  t.after(() => app.close());

  /** A workspace that has connected the GitHub repository and has an item CR-1. */
  async function connect(owner: string, externalId = "4242") {
    const headers = await headerFor(owner);
    const workspace = await app.inject({
      method: "POST",
      url: "/api/workspaces",
      headers,
      payload: { name: `Workspace of ${owner}` },
    });
    const workspaceId: string = workspace.json().data.id;
    const repository = await app.inject({
      method: "POST",
      url: `/api/workspaces/${workspaceId}/repositories`,
      headers,
      payload: { name: "shop", externalId, url: "https://github.com/acme/shop" },
    });
    const repositoryId: string = repository.json().data.id;
    const settings = await app.inject({
      method: "GET",
      url: `/api/workspaces/${workspaceId}/repositories/${repositoryId}/webhook`,
      headers,
    });
    const item = await workItemRepository.create({
      workspaceId,
      projectId: `project-${owner}`,
      projectKey: "CR",
      number: 1,
      type: "TASK",
      title: "Keep the coupon",
      workflowId: "wf",
      workflowStateId: "s",
      reporterUserId: owner,
    });

    return { headers, workspaceId, repositoryId, repository, settings, item };
  }

  function deliver(
    path: string,
    secret: string,
    payload: unknown,
    event = "push",
  ) {
    // Spaced out, so a signature over re-written JSON would not match.
    const body = JSON.stringify(payload, null, 2);
    return app.inject({
      method: "POST",
      url: path,
      headers: {
        "content-type": "application/json",
        "x-github-event": event,
        "x-hub-signature-256": `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`,
      },
      payload: body,
    });
  }

  return { app, connect, deliver, commitRepository, gitLinkRepository, userRepository, workspaceRepository };
}

const MASTER = "a-master-secret-only-used-by-this-test-file";

test("the signature check agrees with the example in GitHub's documentation", () => {
  const secret = "It's a Secret to Everybody";
  const body = Buffer.from("Hello, World!");
  const signature =
    "sha256=757107ea0eb2509fc211221cce984b8a37570b6d7586c22c46f4379c8b043e17";

  assert.equal(isValidGithubSignature(secret, body, signature), true);
  assert.equal(isValidGithubSignature("other", body, signature), false);
  assert.equal(isValidGithubSignature(secret, Buffer.from("Hello"), signature), false);
  assert.equal(isValidGithubSignature(secret, body, signature.slice(7)), false);
  assert.equal(isValidGithubSignature(secret, body, undefined), false);
});

test("a push records its commits and links them by key, and repeating it changes nothing", async (t) => {
  const { app, connect, deliver, commitRepository } = await setup(t, MASTER);
  const { headers, workspaceId, settings, item } = await connect("ada");
  assert.equal(settings.statusCode, 200);
  assert.equal(settings.headers["cache-control"], "no-store");
  const { path, secret } = settings.json().data;

  const payload = push(
    commit("a".repeat(40), "fix: keep the coupon (cr-1), see CR-999 and UTF-8"),
    commit("b".repeat(40), "chore: tidy up"),
  );

  const first = await deliver(path, secret, payload);
  assert.equal(first.statusCode, 200);
  assert.deepEqual(first.json().data, { handled: true, commits: 2, newLinks: 1 });

  const again = await deliver(path, secret, payload);
  assert.equal(again.statusCode, 200);
  assert.deepEqual(again.json().data, { handled: true, commits: 2, newLinks: 0 });

  const stored = await commitRepository.listByWorkspace(workspaceId);
  assert.equal(stored.length, 2);
  const fix = stored.find((entry) => entry.externalId === "a".repeat(40))!;
  assert.equal(fix.committedAt, "2026-12-23T04:30:00.000Z");
  assert.equal(fix.authorName, "Ada");

  const trace = await app.inject({
    method: "GET",
    url: `/api/workspaces/${workspaceId}/commits/${fix.id}`,
    headers,
  });
  assert.deepEqual(
    trace.json().data.workItems.map((entry: { id: string; key: string }) => [entry.id, entry.key]),
    [[item.id, "CR-1"]],
  );
});

test("a commit only links to items in the workspace that connected the repository", async (t) => {
  const { connect, deliver, commitRepository, gitLinkRepository } = await setup(t, MASTER);
  // Both workspaces connected the same GitHub repository and both have a CR-1.
  const ada = await connect("ada");
  const bob = await connect("bob");

  const { path, secret } = ada.settings.json().data;
  assert.notEqual(secret, bob.settings.json().data.secret);
  assert.equal((await deliver(path, secret, push(commit("c1", "CR-1")))).statusCode, 200);

  assert.equal((await gitLinkRepository.getCommitsForWorkItem(ada.item.id, ada.workspaceId)).length, 1);
  assert.equal((await gitLinkRepository.getCommitsForWorkItem(bob.item.id, bob.workspaceId)).length, 0);
  assert.equal((await commitRepository.listByWorkspace(bob.workspaceId)).length, 0);

  // One repository's secret does not open another's address.
  const crossed = await deliver(bob.settings.json().data.path, secret, push(commit("c2", "CR-1")));
  assert.equal(crossed.statusCode, 401);
});

test("deliveries that cannot be trusted record nothing, and do not reveal what exists", async (t) => {
  const { app, connect, deliver, commitRepository } = await setup(t, MASTER);
  const { workspaceId, settings } = await connect("ada");
  const { path, secret } = settings.json().data;
  const payload = push(commit("d1", "CR-1"));

  const wrong = await deliver(path, "not the secret", payload);
  const unknown = await deliver("/api/webhooks/github/no-such-repository", "not the secret", payload);
  const unsigned = await app.inject({ method: "POST", url: path, payload });
  // Checked before the content, so even a broken body only hears "signature".
  const broken = await app.inject({
    method: "POST",
    url: path,
    headers: { "content-type": "application/json", "x-hub-signature-256": "sha256=00" },
    payload: "{",
  });

  for (const response of [wrong, unknown, unsigned, broken]) {
    assert.equal(response.statusCode, 401);
    assert.equal(response.body, wrong.body);
  }
  assert.equal((await commitRepository.listByWorkspace(workspaceId)).length, 0);

  const elsewhere = await deliver(path, secret, { ...payload, repository: { id: 7, full_name: "acme/other" } });
  assert.equal(elsewhere.statusCode, 422);
  assert.equal((await commitRepository.listByWorkspace(workspaceId)).length, 0);
});

test("ping, other events, empty pushes and malformed content get sensible answers", async (t) => {
  const { connect, deliver } = await setup(t, MASTER);
  // Connected by name this time; GitHub's own spelling differs in case.
  const { settings } = await connect("ada", "acme/shop");
  const { path, secret } = settings.json().data;

  assert.equal((await deliver(path, secret, { zen: "Hi", repository: REPOSITORY }, "ping")).statusCode, 200);
  assert.equal((await deliver(path, secret, { action: "opened" }, "issues")).statusCode, 202);
  assert.deepEqual((await deliver(path, secret, push())).json().data, { handled: true, commits: 0, newLinks: 0 });

  for (const payload of [
    [],
    { repository: REPOSITORY },
    push({ id: "x" }),
    push({ ...commit("x", "CR-1"), timestamp: "yesterday-ish" }),
  ]) {
    assert.equal((await deliver(path, secret, payload)).statusCode, 400);
  }
});

test("a push far above the usual body limit is accepted, one above the webhook's own is not", async (t) => {
  const { connect, deliver } = await setup(t, MASTER);
  const { path, secret } = (await connect("ada")).settings.json().data;

  const big = push(...Array.from({ length: 300 }, (_, i) => commit(`big-${i}`, "CR-1 ".repeat(40))));
  assert.ok(JSON.stringify(big).length > 100 * 1024);
  assert.deepEqual((await deliver(path, secret, big)).json().data, { handled: true, commits: 300, newLinks: 300 });

  const huge = await deliver(path, secret, push(commit("huge", "x".repeat(2 * 1024 * 1024))));
  assert.equal(huge.statusCode, 413);
});

test("only ADMIN and above can read the secret, and only in their own workspace", async (t) => {
  const { app, connect, workspaceRepository } = await setup(t, MASTER);
  const { workspaceId, repositoryId, repository } = await connect("ada");
  const bob = await connect("bob");
  const url = `/api/workspaces/${workspaceId}/repositories/${repositoryId}/webhook`;

  assert.equal(repository.body.includes("secret"), false);

  await workspaceRepository.addMember({ workspaceId, userId: "dev", role: "DEVELOPER" });
  assert.equal((await app.inject({ method: "GET", url, headers: await headerFor("dev") })).statusCode, 403);
  assert.equal((await app.inject({ method: "GET", url })).statusCode, 401);
  assert.equal((await app.inject({ method: "GET", url, headers: bob.headers })).statusCode, 404);
  assert.equal(
    (await app.inject({
      method: "GET",
      url: `/api/workspaces/${bob.workspaceId}/repositories/${repositoryId}/webhook`,
      headers: bob.headers,
    })).statusCode,
    404,
  );
});

test("GitHub's form-encoded content type is refused", async (t) => {
  const { app, connect } = await setup(t, MASTER);
  const { path, secret } = (await connect("ada")).settings.json().data;
  const payload = `payload=${encodeURIComponent(JSON.stringify(push()))}`;

  const response = await app.inject({
    method: "POST",
    url: path,
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      "x-github-event": "push",
      "x-hub-signature-256": `sha256=${createHmac("sha256", secret).update(payload).digest("hex")}`,
    },
    payload,
  });
  assert.equal(response.statusCode, 415);
});

test("deliveries have their own, lower rate limit", async (t) => {
  const { app, connect } = await setup(t, MASTER);
  const { headers, workspaceId, settings } = await connect("ada");
  const { path } = settings.json().data;

  const codes: number[] = [];
  for (let i = 0; i <= GITHUB_WEBHOOK_MAX_PER_MINUTE; i += 1) {
    codes.push((await app.inject({ method: "POST", url: path, payload: {} })).statusCode);
  }
  assert.equal(codes.at(-2), 401);
  assert.equal(codes.at(-1), 429);

  // The rest of the API is not affected.
  const other = await app.inject({ method: "GET", url: `/api/workspaces/${workspaceId}/projects`, headers });
  assert.equal(other.statusCode, 200);
});

test("a demo visitor cannot get a webhook secret, though they own their workspace", async (t) => {
  const { connect, userRepository } = await setup(t, MASTER);
  const visitor = await userRepository.create({
    email: "you-1a2b3c@demo.devforge.test",
    passwordHash: "x",
    displayName: "Visitor",
  });
  const real = await userRepository.create({
    email: "ada@example.test",
    passwordHash: "x",
    displayName: "Ada",
  });

  const refused = (await connect(visitor.id)).settings;
  assert.equal(refused.statusCode, 403);
  assert.equal(refused.body.includes("secret"), false);
  assert.equal((await connect(real.id)).settings.statusCode, 200);
});

test("without a master secret the webhook routes do not exist", async (t) => {
  const { connect, deliver } = await setup(t);
  const { settings, repositoryId } = await connect("ada");

  assert.equal(settings.statusCode, 404);
  assert.equal((await deliver(`/api/webhooks/github/${repositoryId}`, "", push())).statusCode, 404);
});
