import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import test, { type TestContext } from "node:test";

import { buildApp } from "../../../app.js";
import { InMemoryWorkspaceRepository } from "../../workspaces/repositories/memory/in-memory-workspace.repository.js";
import { InMemoryUserRepository } from "../../auth/repositories/memory/in-memory-user.repository.js";
import { JwtAccessTokenService } from "../../auth/security/jwt.service.js";

const tokenService = new JwtAccessTokenService({
  secret: "a-signing-secret-only-used-by-this-test-file",
  issuer: "devforge",
  audience: "devforge-api",
  expiresInSeconds: 900,
});

const SHOP = { name: "Acme/Shop", externalId: "Acme/Shop", url: "https://github.com/Acme/Shop" };

async function setup(t: TestContext) {
  const userRepository = new InMemoryUserRepository();
  const workspaceRepository = new InMemoryWorkspaceRepository();
  const app = buildApp({
    workspaceRepository,
    serverOptions: { logger: false },
    accessTokenService: tokenService,
    userRepository,
    webhookMasterSecret: "a-master-secret-only-used-by-this-test-file",
  });
  t.after(() => app.close());

  /** Calls the API as one user, below `/api/workspaces`. */
  const as = async (userId: string) => {
    const token = await tokenService.issue({ userId, sessionId: `s-${userId}` });
    return (method: "GET" | "POST" | "DELETE", path: string, payload?: object) =>
      app.inject({
        method,
        url: `/api/workspaces${path}`,
        headers: { authorization: `Bearer ${token}` },
        ...(payload && { payload }),
      });
  };

  const owner = await as("owner");
  const workspaceId: string = (await owner("POST", "", { name: "Acme" })).json().data.id;
  for (const role of ["ADMIN", "DEVELOPER", "VIEWER"] as const) {
    await workspaceRepository.addMember({ workspaceId, userId: role, role });
  }

  return { app, as, owner, userRepository, repositories: `/${workspaceId}/repositories` };
}

test("a connected repository is listed, and shows when GitHub reached it", async (t) => {
  const { app, as, owner, repositories } = await setup(t);
  const { id } = (await owner("POST", repositories, SHOP)).json().data;
  const viewer = await as("VIEWER");

  const before = await viewer("GET", repositories);
  assert.equal(before.statusCode, 200);
  assert.equal(before.json().data.canConnect, true);
  const [listed] = before.json().data.repositories;
  assert.equal(listed.name, "Acme/Shop");
  assert.equal(listed.commitCount, 0);
  assert.equal(listed.lastDeliveryAt, null);

  const { path, secret } = (await owner("GET", `${repositories}/${id}/webhook`)).json().data;
  assert.ok(!before.body.includes(secret), "the list must not carry the secret");

  const deliver = (event: string, fullName: string, signWith = secret) => {
    const payload = JSON.stringify({
      repository: { id: 1, full_name: fullName },
      commits: [
        {
          id: "a".repeat(40),
          message: "chore: tidy up",
          timestamp: "2026-12-29T10:00:00Z",
          url: "https://github.com/Acme/Shop/commit/a",
        },
      ],
    });
    return app.inject({
      method: "POST",
      url: path,
      headers: {
        "content-type": "application/json",
        "x-github-event": event,
        "x-hub-signature-256": `sha256=${createHmac("sha256", signWith).update(payload).digest("hex")}`,
      },
      payload,
    });
  };
  const now = async () => (await viewer("GET", repositories)).json().data.repositories[0];

  // Neither a stranger nor another repository's webhook counts as connected.
  assert.equal((await deliver("ping", "Acme/Shop", "wrong")).statusCode, 401);
  assert.equal((await deliver("ping", "Acme/Other")).statusCode, 422);
  assert.equal((await now()).lastDeliveryAt, null);

  assert.equal((await deliver("ping", "Acme/Shop")).statusCode, 200);
  assert.ok((await now()).lastDeliveryAt);
  assert.equal((await now()).commitCount, 0);

  assert.equal((await deliver("push", "Acme/Shop")).statusCode, 200);
  assert.equal((await now()).commitCount, 1);
});

test("connecting the same repository twice is refused, whatever its spelling", async (t) => {
  const { as, owner, repositories } = await setup(t);
  assert.equal((await owner("POST", repositories, SHOP)).statusCode, 201);

  const again = await owner("POST", repositories, { ...SHOP, externalId: "acme/SHOP" });
  assert.equal(again.statusCode, 409);
  assert.equal(again.json().message, "This repository is already connected.");

  // Another workspace can still have it.
  const other = await as("someone-else");
  const { id } = (await other("POST", "", { name: "Other" })).json().data;
  assert.equal((await other("POST", `/${id}/repositories`, SHOP)).statusCode, 201);
  // Someone outside the workspace is not even told that it exists.
  assert.equal((await other("GET", repositories)).statusCode, 404);
});

test("a repository needs a name and a web address", async (t) => {
  const { owner, repositories } = await setup(t);
  for (const wrong of [
    { name: "  " },
    { externalId: " " },
    { externalId: "a".repeat(201) },
    { url: "javascript:alert(1)" },
    { url: "http://github.com/Acme/Shop" },
  ]) {
    const { statusCode } = await owner("POST", repositories, { ...SHOP, ...wrong });
    assert.equal(statusCode, 400, JSON.stringify(wrong).slice(0, 60));
  }
});

test("an admin can remove a repository until it has commits", async (t) => {
  const { as, owner, repositories } = await setup(t);
  const { id } = (await owner("POST", repositories, SHOP)).json().data;
  const [admin, developer] = [await as("ADMIN"), await as("DEVELOPER")];

  assert.equal((await developer("DELETE", `${repositories}/${id}`)).statusCode, 403);
  assert.equal((await admin("DELETE", `${repositories}/${randomUUID()}`)).statusCode, 404);
  assert.equal((await admin("DELETE", `${repositories}/${id}`)).statusCode, 204);
  assert.deepEqual((await admin("GET", repositories)).json().data.repositories, []);

  const { id: used } = (await owner("POST", repositories, SHOP)).json().data;
  const commit = await developer("POST", `${repositories}/${used}/commits`, {
    externalId: "abc123",
    message: "chore: first",
    authorName: "Ada",
    authorEmail: "ada@example.test",
    committedAt: "2026-12-29T10:00:00.000Z",
    url: "https://github.com/Acme/Shop/commit/abc123",
  });
  assert.equal(commit.statusCode, 201);
  assert.equal((await admin("DELETE", `${repositories}/${used}`)).statusCode, 409);
  assert.equal((await admin("GET", repositories)).json().data.repositories.length, 1);
});

test("the list says that a demo visitor cannot connect one", async (t) => {
  const { as, userRepository } = await setup(t);
  const visitor = await userRepository.create({
    email: "you-1a2b3c@demo.devforge.test",
    passwordHash: "x",
    displayName: "You",
  });
  const demo = await as(visitor.id);
  const { id } = (await demo("POST", "", { name: "Demo" })).json().data;

  assert.equal((await demo("GET", `/${id}/repositories`)).json().data.canConnect, false);
});
