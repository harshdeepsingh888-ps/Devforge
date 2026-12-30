import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test, { type TestContext } from "node:test";

import { buildApp } from "../../app.js";
import { prisma } from "../../infrastructure/database/prisma.js";
import { AccountService } from "../account/account.service.js";
import { PrismaAccountRepository } from "../account/prisma-account.repository.js";
import { createAuthenticationModule } from "../auth/auth.module.js";
import { Argon2PasswordService } from "../auth/services/password.service.js";
import { isDemoEmail } from "../demo/demo.service.js";
import { PrismaWorkspaceRepository } from "../workspaces/repositories/prisma/prisma-workspace.repository.js";
import { AccessKeyService, MAX_KEYS_PER_PERSON } from "./access-key.service.js";
import { PrismaAccessKeyRepository } from "./prisma-access-key.repository.js";

const random = () => randomBytes(12).toString("base64url");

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
  const accessKeys = new AccessKeyService({
    keys: new PrismaAccessKeyRepository(prisma),
    users: authentication.userRepository,
    isDemoEmail,
  });
  const workspaces = new PrismaWorkspaceRepository();
  const app = buildApp({
    serverOptions: { logger: false },
    authenticationService: authentication.authenticationService,
    accessTokenService: authentication.accessTokenService,
    accountService: new AccountService({
      accounts: new PrismaAccountRepository(prisma),
      passwords: new Argon2PasswordService(),
      isDemoEmail,
    }),
    accessKeyService: accessKeys,
    workspaceRepository: workspaces,
  });

  const users: string[] = [];
  const spaces: string[] = [];
  t.after(async () => {
    await app.close();
    await prisma.workspace.deleteMany({ where: { id: { in: spaces } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
  });

  const call = (
    token: string,
    method: "GET" | "POST" | "DELETE",
    url: string,
    payload?: object,
  ) =>
    app.inject({
      method,
      url,
      headers: { authorization: `Bearer ${token}` },
      ...(payload && { payload }),
    });

  /** Someone with an account and a workspace of their own. */
  async function person(domain = "example.test") {
    const password = random();
    const response = await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: `keys-${random()}@${domain}`, password, displayName: "Ada" },
    });
    const { user, accessToken } = response.json();
    users.push(user.id);
    const made = await call(accessToken, "POST", "/api/workspaces", { name: "Keys" });
    const workspaceId: string = made.json().data.id;
    spaces.push(workspaceId);
    return { userId: user.id as string, accessToken: accessToken as string, password, workspaceId };
  }

  const createKey = (who: { accessToken: string; workspaceId: string }, name = "Laptop") =>
    call(who.accessToken, "POST", "/api/account/keys", { workspaceId: who.workspaceId, name });
  const listKeys = async (who: { accessToken: string }) =>
    (await call(who.accessToken, "GET", "/api/account/keys")).json().data;

  return { app, call, person, createKey, listKeys, accessKeys, workspaces };
}

test("a key is shown once, stored as a hash, and names its holder and workspace", async (t) => {
  const { person, createKey, listKeys, accessKeys } = await setup(t);
  const ada = await person();

  const created = await createKey(ada, "  Work laptop ");
  assert.equal(created.statusCode, 201);
  assert.equal(created.headers["cache-control"], "no-store");
  const { key, id } = created.json().data;
  assert.match(key, /^devforge_[A-Za-z0-9_-]{43}$/);

  const [listed] = await listKeys(ada);
  assert.deepEqual(
    { ...listed, createdAt: null },
    { id, workspaceId: ada.workspaceId, workspaceName: "Keys", name: "Work laptop", lastUsedAt: null, createdAt: null },
  );
  const stored = await prisma.accessKey.findUniqueOrThrow({ where: { id } });
  assert.ok(!JSON.stringify(stored).includes(key));

  assert.deepEqual(await accessKeys.findHolder(key), {
    keyId: id,
    userId: ada.userId,
    workspaceId: ada.workspaceId,
  });
  assert.notEqual((await listKeys(ada))[0].lastUsedAt, null);
  for (const wrong of ["", "devforge_", `${key}x`, `devforge_${"a".repeat(43)}`]) {
    assert.equal(await accessKeys.findHolder(wrong), null);
  }
});

test("a key is not a sign-in: the rest of the API refuses it", async (t) => {
  const { person, createKey, call } = await setup(t);
  const ada = await person();
  const { key } = (await createKey(ada)).json().data;

  for (const url of ["/api/workspaces", "/api/account", "/api/account/keys"]) {
    assert.equal((await call(key, "GET", url)).statusCode, 401);
  }
  assert.equal((await createKey({ ...ada, accessToken: key })).statusCode, 401);
});

test("people only make keys for their own workspaces, and only delete their own keys", async (t) => {
  const { person, createKey, listKeys, call, accessKeys } = await setup(t);
  const [ada, mallory] = [await person(), await person()];
  const { key, id } = (await createKey(ada)).json().data;

  const foreign = await createKey({ ...mallory, workspaceId: ada.workspaceId });
  assert.equal(foreign.statusCode, 404);
  const url = `/api/account/keys/${id}`;
  assert.equal((await call(mallory.accessToken, "DELETE", url)).statusCode, 404);
  assert.deepEqual(await listKeys(mallory), []);
  assert.notEqual(await accessKeys.findHolder(key), null);

  assert.equal((await call(ada.accessToken, "DELETE", url)).statusCode, 204);
  assert.equal(await accessKeys.findHolder(key), null);
  assert.equal((await call(ada.accessToken, "DELETE", url)).statusCode, 404);
});

test("a new password deletes the person's keys", async (t) => {
  const { person, createKey, call, accessKeys } = await setup(t);
  const [ada, other] = [await person(), await person()];
  const { key } = (await createKey(ada)).json().data;
  const { key: untouched } = (await createKey(other)).json().data;

  const changed = await call(ada.accessToken, "POST", "/api/account/password", {
    currentPassword: ada.password,
    newPassword: random(),
  });
  assert.deepEqual(changed.json(), { data: { endedSessions: 0, deletedKeys: 1, endedConnections: 0 } });
  assert.equal(await accessKeys.findHolder(key), null);
  assert.notEqual(await accessKeys.findHolder(untouched), null);
});

test("an ended session cannot leave a key behind", async (t) => {
  const { person, createKey, call } = await setup(t);
  const ada = await person();
  await call(ada.accessToken, "POST", "/api/auth/logout", {});
  assert.equal((await createKey(ada)).statusCode, 401);
  assert.equal(await prisma.accessKey.count({ where: { userId: ada.userId } }), 0);
});

test("leaving a workspace ends the keys for it", async (t) => {
  const { person, createKey, accessKeys, workspaces } = await setup(t);
  const [owner, member] = [await person(), await person()];
  await workspaces.addMember({
    workspaceId: owner.workspaceId,
    userId: member.userId,
    role: "DEVELOPER",
  });
  const { key } = (await createKey({ ...member, workspaceId: owner.workspaceId })).json().data;
  const { key: own } = (await createKey(member)).json().data;

  await workspaces.removeMember(owner.workspaceId, member.userId);
  assert.equal(await accessKeys.findHolder(key), null);
  assert.notEqual(await accessKeys.findHolder(own), null);
});

test("the number of keys is limited, even when they are asked for together", async (t) => {
  const { person, createKey, listKeys } = await setup(t);
  const ada = await person();
  const answers = await Promise.all(
    Array.from({ length: MAX_KEYS_PER_PERSON + 2 }, () => createKey(ada)),
  );
  assert.equal(answers.filter(({ statusCode }) => statusCode === 409).length, 2);
  assert.equal((await listKeys(ada)).length, MAX_KEYS_PER_PERSON);
});

test("a demo account cannot have keys, and a key needs a name", async (t) => {
  const { person, createKey } = await setup(t);
  assert.equal((await createKey(await person("demo.devforge.test"))).statusCode, 403);
  const ada = await person();
  for (const name of ["", "  ", "a".repeat(61)]) {
    assert.equal((await createKey(ada, name)).statusCode, 400);
  }
});
