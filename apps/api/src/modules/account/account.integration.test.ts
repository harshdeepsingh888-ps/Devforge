import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test, { type TestContext } from "node:test";

import { buildApp } from "../../app.js";
import { prisma } from "../../infrastructure/database/prisma.js";
import { createAuthenticationModule } from "../auth/auth.module.js";
import { Argon2PasswordService } from "../auth/services/password.service.js";
import { isDemoEmail } from "../demo/demo.service.js";
import { MAX_PASSWORD_ATTEMPTS } from "./account.routes.js";
import { AccountService } from "./account.service.js";
import { PrismaAccountRepository } from "./prisma-account.repository.js";

const newPassword = () => randomBytes(12).toString("base64url");

/** The real app, sign-in included, on the real database. */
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
  const accounts = new PrismaAccountRepository(prisma);
  const app = buildApp({
    serverOptions: { logger: false },
    authenticationService: authentication.authenticationService,
    accessTokenService: authentication.accessTokenService,
    accountService: new AccountService({
      accounts,
      passwords: new Argon2PasswordService(),
      isDemoEmail,
    }),
  });

  const emails: string[] = [];
  t.after(async () => {
    await app.close();
    await prisma.user.deleteMany({ where: { email: { in: emails } } });
  });

  const post = (url: string, payload: object, accessToken?: string) =>
    app.inject({
      method: "POST",
      url,
      payload,
      ...(accessToken && { headers: { authorization: `Bearer ${accessToken}` } }),
    });

  async function register(domain = "example.test") {
    const email = `account-${randomBytes(6).toString("hex")}@${domain}`;
    const password = newPassword();
    emails.push(email);
    const response = await post("/api/auth/register", { email, password, displayName: "Ada" });
    assert.equal(response.statusCode, 201);
    return { email, password, ...response.json() };
  }

  const signIn = (email: string, password: string) =>
    post("/api/auth/login", { email, password });
  const refresh = async (refreshToken: string) =>
    (await post("/api/auth/refresh", { refreshToken })).statusCode;

  return { app, accounts, post, register, signIn, refresh };
}

test("a new password ends every other session and keeps the one that asked", async (t) => {
  const { post, register, signIn, refresh } = await setup(t);
  const here = await register();
  const there = (await signIn(here.email, here.password)).json();
  const bystander = await register();
  const password = newPassword();

  const changed = await post(
    "/api/account/password",
    { currentPassword: here.password, newPassword: password },
    here.accessToken,
  );
  assert.equal(changed.statusCode, 200);
  assert.deepEqual(changed.json(), { data: { endedSessions: 1, deletedKeys: 0, endedConnections: 0 } });

  assert.equal((await signIn(here.email, here.password)).statusCode, 401);
  assert.equal((await signIn(here.email, password)).statusCode, 200);
  assert.equal(await refresh(there.refreshToken), 401);
  assert.equal(await refresh(here.refreshToken), 200);
  assert.equal(await refresh(bystander.refreshToken), 200);
});

test("a refused password change changes nothing and is not a 401", async (t) => {
  const { post, register, signIn, refresh } = await setup(t);
  const user = await register();
  const other = (await signIn(user.email, user.password)).json();
  const attempt = (currentPassword: string, next: string) =>
    post("/api/account/password", { currentPassword, newPassword: next }, user.accessToken);

  const wrong = await attempt("not the password", newPassword());
  assert.equal(wrong.statusCode, 400);
  assert.equal(wrong.json().error, "WRONG_PASSWORD");
  assert.equal((await attempt(user.password, user.password)).json().error, "SAME_PASSWORD");
  assert.equal((await attempt(user.password, "short")).statusCode, 400);

  assert.equal((await signIn(user.email, user.password)).statusCode, 200);
  assert.equal(await refresh(other.refreshToken), 200);
});

test("password guesses are limited per account, not per address", async (t) => {
  const { post, register } = await setup(t);
  const [user, neighbour] = [await register(), await register()];
  const guess = async (who: { accessToken: string }) =>
    (
      await post(
        "/api/account/password",
        { currentPassword: "a guess", newPassword: newPassword() },
        who.accessToken,
      )
    ).statusCode;

  for (let count = 0; count < MAX_PASSWORD_ATTEMPTS; count += 1) {
    assert.equal(await guess(user), 400);
  }
  assert.equal(await guess(user), 429);
  assert.equal(await guess(neighbour), 400);
});

test("a session that has ended cannot change the password with its last access token", async (t) => {
  const { post, register, signIn } = await setup(t);
  const user = await register();
  assert.equal((await post("/api/auth/logout", {}, user.accessToken)).statusCode, 204);

  const refused = await post(
    "/api/account/password",
    { currentPassword: user.password, newPassword: newPassword() },
    user.accessToken,
  );
  assert.equal(refused.statusCode, 401);
  assert.equal((await signIn(user.email, user.password)).statusCode, 200);
});

test("of two password changes at once only one wins", async (t) => {
  const { accounts, register } = await setup(t);
  const { user } = await register();
  const { passwordHash } = (await accounts.findById(user.id))!;
  const session = await prisma.session.findFirstOrThrow({ where: { userId: user.id } });

  const results = await Promise.all(
    ["hash-a", "hash-b"].map((newPasswordHash) =>
      accounts.changePassword({
        userId: user.id,
        sessionId: session.id,
        currentPasswordHash: passwordHash,
        newPasswordHash,
      }),
    ),
  );
  assert.equal(results.filter((result) => result === null).length, 1);
});

test("people read and rename their own account only", async (t) => {
  const { app, register } = await setup(t);
  const user = await register();
  const call = (method: "GET" | "PATCH", payload?: object, accessToken = user.accessToken) =>
    app.inject({
      method,
      url: "/api/account",
      headers: accessToken ? { authorization: `Bearer ${accessToken}` } : {},
      ...(payload && { payload }),
    });

  const read = await call("GET");
  assert.equal(read.statusCode, 200);
  assert.equal(read.json().data.email, user.email);
  assert.equal(read.json().data.isDemo, false);
  assert.ok(!read.body.toLowerCase().includes("hash"));

  const renamed = await call("PATCH", { displayName: "  Ada Lovelace " });
  assert.equal(renamed.json().data.displayName, "Ada Lovelace");
  for (const displayName of ["", "   ", "a".repeat(81)]) {
    assert.equal((await call("PATCH", { displayName })).statusCode, 400);
  }
  assert.equal((await call("PATCH", { email: "x@example.test" })).statusCode, 400);
  assert.equal((await call("GET")).json().data.displayName, "Ada Lovelace");
  assert.equal((await call("GET", undefined, "")).statusCode, 401);
});

test("a demo account is marked as one and has no password to change", async (t) => {
  const { app, post, register } = await setup(t);
  const visitor = await register("demo.devforge.test");
  const read = await app.inject({
    url: "/api/account",
    headers: { authorization: `Bearer ${visitor.accessToken}` },
  });
  assert.equal(read.json().data.isDemo, true);

  const refused = await post(
    "/api/account/password",
    { currentPassword: visitor.password, newPassword: newPassword() },
    visitor.accessToken,
  );
  assert.equal(refused.statusCode, 403);
});
