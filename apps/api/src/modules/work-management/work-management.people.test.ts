import assert from "node:assert/strict";
import test from "node:test";

import { buildApp } from "../../app.js";
import { InMemoryUserRepository } from "../auth/repositories/memory/in-memory-user.repository.js";
import { JwtAccessTokenService } from "../auth/security/jwt.service.js";
import { InMemoryWorkspaceRepository } from "../workspaces/repositories/memory/in-memory-workspace.repository.js";
import { resolvePeople, withAuthors, withPeople } from "./work-management.people.js";

const JWT_SECRET = "devforge-default-development-jwt-signing-secret-key-32bytes";

test("@devforge/api: people — only id and displayName are ever exposed", async () => {
  const users = new InMemoryUserRepository();
  const ada = await users.create({
    email: "ada@example.test",
    passwordHash: "hash-that-must-not-leak",
    displayName: "Ada",
  });

  const people = await resolvePeople(users, [ada.id, ada.id]);

  assert.deepEqual([...people.values()], [{ id: ada.id, displayName: "Ada" }]);
});

test("@devforge/api: people — an author that cannot be found is null, not an error", async () => {
  const users = new InMemoryUserRepository();
  const ada = await users.create({
    email: "ada@example.test",
    passwordHash: "x",
    displayName: "Ada",
  });

  const comments = await withAuthors(users, [
    { id: "c1", authorUserId: ada.id },
    { id: "c2", authorUserId: "gone" },
  ]);
  const entries = await withPeople(users, [
    { id: "h1", actorUserId: "gone", fromAssigneeUserId: null, toAssigneeUserId: "gone" },
  ]);

  assert.deepEqual(comments[0]?.author, { id: ada.id, displayName: "Ada" });
  assert.equal(comments[1]?.author, null);
  assert.equal(entries[0]?.actor, null);
});

test("@devforge/api: people — each distinct user is looked up once", async () => {
  let lookups = 0;
  const counting = {
    async findById(userId: string) {
      lookups += 1;
      return {
        id: userId,
        email: "e@example.test",
        passwordHash: "h",
        displayName: `User ${userId}`,
        avatarUrl: null,
        createdAt: "",
        updatedAt: "",
      };
    },
  };

  await withAuthors(counting, [
    { authorUserId: "a" },
    { authorUserId: "b" },
    { authorUserId: "a" },
    { authorUserId: "a" },
  ]);

  assert.equal(lookups, 2);
});

test("@devforge/api: comments and history name their author and actor over HTTP", async () => {
  const jwt = new JwtAccessTokenService({
    secret: JWT_SECRET,
    issuer: "devforge",
    audience: "devforge-api",
    expiresInSeconds: 900,
  });
  const users = new InMemoryUserRepository();
  const workspaceRepository = new InMemoryWorkspaceRepository();
  const app = buildApp({ accessTokenService: jwt, userRepository: users, workspaceRepository });

  const owner = await users.create({
    email: "owner@example.test",
    passwordHash: "secret-hash",
    displayName: "Olive Owner",
  });
  const dev = await users.create({
    email: "dev@example.test",
    passwordHash: "secret-hash",
    displayName: "Dev Dana",
  });
  const ownerAuth = {
    authorization: `Bearer ${await jwt.issue({ userId: owner.id, sessionId: "s1" })}`,
  };
  const devAuth = {
    authorization: `Bearer ${await jwt.issue({ userId: dev.id, sessionId: "s2" })}`,
  };

  const workspace = (
    await app.inject({
      method: "POST",
      url: "/api/workspaces",
      headers: ownerAuth,
      payload: { name: "People", slug: "people-ws" },
    })
  ).json().data;
  await workspaceRepository.addMember({ workspaceId: workspace.id, userId: dev.id, role: "DEVELOPER" });
  const project = (
    await app.inject({
      method: "POST",
      url: `/api/workspaces/${workspace.id}/projects`,
      headers: ownerAuth,
      payload: { name: "Engine" },
    })
  ).json().data;
  await app.inject({
    method: "POST",
    url: `/api/workspaces/${workspace.id}/workflows`,
    headers: ownerAuth,
    payload: { name: "Flow", isDefault: true },
  });
  const item = (
    await app.inject({
      method: "POST",
      url: `/api/workspaces/${workspace.id}/projects/${project.id}/work-items`,
      headers: devAuth,
      payload: { type: "TASK", title: "Name the author" },
    })
  ).json().data;

  const posted = await app.inject({
    method: "POST",
    url: `/api/workspaces/${workspace.id}/work-items/${item.id}/comments`,
    headers: devAuth,
    payload: { content: "Looks good." },
  });
  assert.equal(posted.statusCode, 201);
  assert.deepEqual(posted.json().data.author, { id: dev.id, displayName: "Dev Dana" });

  const listed = await app.inject({
    method: "GET",
    url: `/api/workspaces/${workspace.id}/work-items/${item.id}/comments`,
    headers: ownerAuth,
  });
  assert.equal(listed.statusCode, 200);
  assert.deepEqual(listed.json().data[0].author, { id: dev.id, displayName: "Dev Dana" });

  const edited = await app.inject({
    method: "PATCH",
    url: `/api/workspaces/${workspace.id}/comments/${posted.json().data.id}`,
    headers: devAuth,
    payload: { content: "Looks great." },
  });
  assert.equal(edited.statusCode, 200);
  assert.equal(edited.json().data.content, "Looks great.");
  assert.deepEqual(edited.json().data.author, { id: dev.id, displayName: "Dev Dana" });

  const history = await app.inject({
    method: "GET",
    url: `/api/workspaces/${workspace.id}/work-items/${item.id}/history`,
    headers: ownerAuth,
  });
  assert.equal(history.statusCode, 200);
  const entries = history.json().data as Array<{ action: string; actor: unknown }>;
  assert.ok(entries.length >= 2);
  for (const entry of entries) {
    assert.deepEqual(entry.actor, { id: dev.id, displayName: "Dev Dana" });
  }

  // Nothing but id and displayName about a person may appear in any response.
  const everything = [posted.body, listed.body, edited.body, history.body].join("\n");
  assert.ok(!everything.includes("example.test"), "an email address leaked");
  assert.ok(!everything.includes("secret-hash"), "a password hash leaked");
});
