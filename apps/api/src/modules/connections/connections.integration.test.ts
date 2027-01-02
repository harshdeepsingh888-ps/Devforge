import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { createServer, type AddressInfo } from "node:net";
import test, { type TestContext } from "node:test";

import {
  Client,
  StreamableHTTPClientTransport,
  discoverOAuthServerInfo,
  exchangeAuthorization,
  refreshAuthorization,
  registerClient,
  startAuthorization,
} from "@modelcontextprotocol/client";

import { buildApp } from "../../app.js";
import { prisma } from "../../infrastructure/database/prisma.js";
import { AccessKeyService } from "../access-keys/access-key.service.js";
import { PrismaAccessKeyRepository } from "../access-keys/prisma-access-key.repository.js";
import { AccountService } from "../account/account.service.js";
import { PrismaAccountRepository } from "../account/prisma-account.repository.js";
import { createAuthenticationModule } from "../auth/auth.module.js";
import { Argon2PasswordService } from "../auth/services/password.service.js";
import { isDemoEmail } from "../demo/demo.service.js";
import { PrismaProjectActivityRepository } from "../project-standing/prisma-project-activity.repository.js";
import { PrismaProjectNoteRepository } from "../project-standing/project-note.repository.js";
import { PrismaProjectRepository } from "../projects/prisma-project.repository.js";
import { PrismaSearchRepository } from "../search/search.repository.js";
import { PrismaCommentRepository } from "../work-management/repositories/prisma/prisma-comment.repository.js";
import { PrismaWorkItemHistoryRepository } from "../work-management/repositories/prisma/prisma-work-item-history.repository.js";
import { PrismaWorkItemRepository } from "../work-management/repositories/prisma/prisma-work-item.repository.js";
import { PrismaWorkflowRepository } from "../work-management/repositories/prisma/prisma-workflow.repository.js";
import { PrismaWorkspaceRepository } from "../workspaces/repositories/prisma/prisma-workspace.repository.js";
import {
  ACCESS_LASTS_SECONDS,
  ConnectionService,
  MAX_CONNECTIONS_PER_PERSON,
} from "./connection.service.js";
import { cleanName, shortName } from "./clients.js";
import { PrismaConnectionRepository } from "./prisma-connection.repository.js";

const MINUTE = 60_000;
const HERE = "http://localhost:3118/callback";
const freePort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const probe = createServer().once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => resolve(port));
    });
  });
const random = () => randomBytes(12).toString("base64url");

/** The real app on a real port and database, reached with the official client's own sign-in. */
async function setup(t: TestContext) {
  const secret = "a-signing-secret-only-used-by-this-test-file";
  const authentication = createAuthenticationModule({
    accessToken: { secret, issuer: "devforge", audience: "devforge-api", expiresInSeconds: 900 },
    refreshTokenExpiresInSeconds: 3600,
  });
  const clock = { ahead: 0 };
  const users = authentication.userRepository;
  // The address must be known before the server listens, as it is in production.
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const app = buildApp({
    serverOptions: { logger: false },
    authenticationService: authentication.authenticationService,
    accessTokenService: authentication.accessTokenService,
    userRepository: users,
    accountService: new AccountService({
      accounts: new PrismaAccountRepository(prisma),
      passwords: new Argon2PasswordService(),
      isDemoEmail,
    }),
    accessKeyService: new AccessKeyService({
      keys: new PrismaAccessKeyRepository(prisma),
      users,
      isDemoEmail,
    }),
    connectionService: new ConnectionService({
      connections: new PrismaConnectionRepository(prisma),
      users,
      isDemoEmail,
      masterSecret: secret,
      origin,
      now: () => Date.now() + clock.ahead,
    }),
    workspaceRepository: new PrismaWorkspaceRepository(),
    projectRepository: new PrismaProjectRepository(),
    workItemRepository: new PrismaWorkItemRepository(),
    workflowRepository: new PrismaWorkflowRepository(),
    commentRepository: new PrismaCommentRepository(),
    workItemHistoryRepository: new PrismaWorkItemHistoryRepository(),
    projectNoteRepository: new PrismaProjectNoteRepository(prisma),
    projectActivityRepository: new PrismaProjectActivityRepository(prisma),
    searchRepository: new PrismaSearchRepository(prisma),
  });
  await app.listen({ port, host: "127.0.0.1" });

  const people: string[] = [];
  const spaces: string[] = [];
  t.after(async () => {
    await app.close();
    await prisma.workspace.deleteMany({ where: { id: { in: spaces } } });
    await prisma.user.deleteMany({ where: { id: { in: people } } });
  });

  const call = (token: string, method: "GET" | "POST" | "DELETE", url: string, payload?: object) =>
    app.inject({
      method,
      url,
      headers: { authorization: `Bearer ${token}` },
      ...(payload && { payload }),
    });

  async function person(domain = "example.test") {
    const password = random();
    const response = await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: `connect-${random()}@${domain}`, password, displayName: "Ada" },
    });
    const { user, accessToken } = response.json();
    people.push(user.id);
    const made = await call(accessToken, "POST", "/api/workspaces", { name: "Forge" });
    const workspaceId: string = made.json().data.id;
    spaces.push(workspaceId);
    return { userId: user.id as string, accessToken: accessToken as string, password, workspaceId };
  }
  type Person = Awaited<ReturnType<typeof person>>;

  const found = await discoverOAuthServerInfo(`${origin}/mcp`);
  assert.ok(found.authorizationServerMetadata);
  const { authorizationServerUrl } = found;
  const metadata = found.authorizationServerMetadata;
  const resource = new URL(`${origin}/mcp`);

  /** What an assistant does before the browser opens. */
  async function ask(redirectUri = HERE) {
    const client = await registerClient(authorizationServerUrl, {
      metadata,
      clientMetadata: { client_name: "Claude Code (devforge)", redirect_uris: [redirectUri] },
    });
    const { authorizationUrl, codeVerifier } = await startAuthorization(authorizationServerUrl, {
      metadata,
      clientInformation: client,
      redirectUrl: redirectUri,
      state: "a-state",
      resource,
    });
    const request = Object.fromEntries(authorizationUrl.searchParams) as Record<string, string>;
    return { client, codeVerifier, request, page: authorizationUrl, redirectUri };
  }
  type Asked = Awaited<ReturnType<typeof ask>>;

  const approve = (who: Person, request: object, workspaceId = who.workspaceId) =>
    call(who.accessToken, "POST", "/api/oauth/approve", { workspaceId, request });

  /** What comes back to the assistant after "Allow". */
  async function allow(who: Person, asked: Asked) {
    const answer = await approve(who, asked.request);
    assert.equal(answer.statusCode, 200, answer.body);
    return new URL(answer.json().data.continueTo);
  }

  const redeem = (asked: Asked, back: URL, changes: object = {}) =>
    exchangeAuthorization(authorizationServerUrl, {
      metadata,
      clientInformation: asked.client,
      authorizationCode: back.searchParams.get("code")!,
      iss: back.searchParams.get("iss")!,
      codeVerifier: asked.codeVerifier,
      redirectUri: asked.redirectUri,
      resource,
      ...changes,
    });

  const renew = (asked: Asked, refreshToken: string, changes: object = {}) =>
    refreshAuthorization(authorizationServerUrl, {
      metadata,
      clientInformation: asked.client,
      refreshToken,
      resource,
      ...changes,
    });

  async function connect(who: Person) {
    const asked = await ask();
    return { asked, tokens: await redeem(asked, await allow(who, asked)) };
  }

  const useMcp = (token: string) =>
    app.inject({
      method: "POST",
      url: "/mcp",
      headers: {
        authorization: `Bearer ${token}`,
        accept: "application/json, text/event-stream",
      },
      payload: {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-06-18",
          capabilities: {},
          clientInfo: { name: "test", version: "1" },
        },
      },
    });
  const works = async (token: string) => (await useMcp(token)).statusCode === 200;
  const connections = async (who: Person) =>
    (await call(who.accessToken, "GET", "/api/account/connections")).json().data;

  return {
    app, origin, clock, call, person, ask, approve, allow, redeem, renew, connect, useMcp, works,
    connections,
  };
}

const isRefusedAs = (code: string) => (error: unknown) => {
  assert.match(`${(error as { code?: string }).code} ${String(error)}`, new RegExp(code));
  return true;
};

test("Connections — an assistant finds its way in, and acts for one person in one workspace", async (t) => {
  const { origin, person, ask, allow, redeem, works, call, connections } = await setup(t);
  const ada = await person();
  const asked = await ask();
  assert.equal(asked.page.origin + asked.page.pathname, `${origin}/authorize`);

  const shown = await call(ada.accessToken, "POST", "/api/oauth/request", asked.request);
  const { declineTo, ...rest } = shown.json().data;
  assert.deepEqual(rest, {
    clientName: "Claude Code (devforge)",
    shownAs: "Claude Code",
    receiver: "this computer",
    isDemo: false,
  });
  assert.match(declineTo, /^http:\/\/localhost:3118\/callback\?error=access_denied&state=a-state&iss=/);

  const back = await allow(ada, asked);
  assert.equal(back.origin + back.pathname, HERE);
  assert.equal(back.searchParams.get("state"), "a-state");
  // Not in the list before the assistant came for its tokens.
  assert.deepEqual(await connections(ada), []);

  const tokens = await redeem(asked, back);
  assert.equal(tokens.expires_in, ACCESS_LASTS_SECONDS);
  const client = new Client({ name: "test", version: "1" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${origin}/mcp`), {
      requestInit: { headers: { authorization: `Bearer ${tokens.access_token}` } },
    }),
  );
  assert.ok((await client.listTools()).tools.length > 5);
  await client.close();

  const [connection] = await connections(ada);
  assert.equal(connection.clientName, "Claude Code (devforge)");
  assert.equal(connection.workspaceName, "Forge");
  assert.ok(connection.lastUsedAt);

  // Neither token opens the rest of the API, and a sign-in does not open /mcp.
  for (const token of [tokens.access_token, tokens.refresh_token!]) {
    assert.equal((await call(token, "GET", "/api/account")).statusCode, 401);
  }
  for (const token of [tokens.refresh_token!, back.searchParams.get("code")!, ada.accessToken]) {
    assert.equal(await works(token), false);
  }
});

test("Connections — everyone reads whose assistant did it, and which one", async (t) => {
  const { origin, person, connect, call } = await setup(t);
  const ada = await person();
  const { tokens } = await connect(ada);
  const client = new Client({ name: "test", version: "1" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${origin}/mcp`), {
      requestInit: { headers: { authorization: `Bearer ${tokens.access_token}` } },
    }),
  );
  const use = async (name: string, input: Record<string, unknown>) => {
    const { content, isError } = await client.callTool({ name, arguments: input });
    const text = (content as { text: string }[]).map((part) => part.text).join("\n");
    assert.ok(!isError, text);
    return text;
  };
  await use("create_project", { name: "Shop" });
  await use("create_items", { project: "Shop", items: [{ type: "TASK", title: "Checkout" }] });
  const { id, key } = await prisma.workItem
    .findFirstOrThrow({ where: { workspaceId: ada.workspaceId }, include: { project: true } })
    .then((item) => ({ id: item.id, key: `${item.project.key}-${item.number}` }));
  await use("move_item", { item: key, state: "In Progress" });
  await use("add_comment", { item: key, text: "The coupon is half done" });
  await use("leave_note", { project: "Shop", text: "Next: the refund" });

  assert.match(await use("get_item", { item: key }), /Ada through Claude Code, .*half done/);
  const status = await use("get_project_status", { project: "Shop" });
  assert.match(status, /written by Ada through Claude Code on \S+:\nNext: the refund/);
  assert.match(await use("search", { text: "coupon" }), /Ada through Claude Code/);
  await use("propose_decision", { title: "Keep it", context: "a", decision: "b", consequences: "c" });
  await client.close();

  const decisions = async (path = "") =>
    (await call(ada.accessToken, "GET", `/api/workspaces/${ada.workspaceId}/adrs${path}`))
      .json().data;
  const [listed] = await decisions();
  for (const decision of [listed, await decisions(`/${listed.id}`)]) {
    assert.deepEqual([decision.byAssistant, decision.assistantName], [true, "Claude Code"]);
  }

  const read = async (part: string) =>
    (await call(ada.accessToken, "GET", `/api/workspaces/${ada.workspaceId}/work-items/${id}/${part}`))
      .json().data;
  assert.equal((await read("comments"))[0].assistantName, "Claude Code");
  for (const { action, metadataJson } of await read("history")) {
    if (action !== "COMMENTED") {
      assert.deepEqual(JSON.parse(metadataJson), { via: "assistant", assistant: "Claude Code" });
    }
  }
});

test("Connections — a name others read is one short line, or none", () => {
  const shown = (name: unknown) => shortName(cleanName(name));
  assert.equal(shown("Claude Code (devforge)"), "Claude Code");
  assert.equal(shown("Claude\n\u202e  Code"), "Claude Code");
  assert.equal(shown("Gemini CLI MCP Client"), "Gemini CLI");
  assert.equal(shown("MCP Client"), "MCP Client");
  assert.equal(shown("x".repeat(500))?.length, 60);
  for (const nothing of [undefined, 7, "", " \n\u200b "]) assert.equal(shown(nothing), null);
});

test("Connections — /mcp says where to sign in, and nothing else pretends to know", async (t) => {
  const { app, origin, useMcp } = await setup(t);
  const metadata = `resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp"`;
  const bare = await app.inject({ method: "POST", url: "/mcp", payload: {} });
  assert.equal(bare.statusCode, 401);
  assert.equal(bare.headers["www-authenticate"], `Bearer ${metadata}`);
  assert.equal(
    (await useMcp("devforge_nonsense")).headers["www-authenticate"],
    `Bearer error="invalid_token", ${metadata}`,
  );
  // The address comes from the settings, whatever the request claims.
  const lied = await app.inject({
    url: "/.well-known/oauth-protected-resource/mcp",
    headers: { host: "evil.example" },
  });
  assert.deepEqual(lied.json().authorization_servers, [origin]);
  assert.equal((await app.inject("/.well-known/openid-configuration")).statusCode, 404);
});

test("Connections — codes only ever go to Claude or to the person's own computer", async (t) => {
  const { app, person, ask, approve, allow } = await setup(t);
  const register = (redirect_uris: unknown) =>
    app.inject({ method: "POST", url: "/api/oauth/register", payload: { redirect_uris } });
  for (const address of [
    "https://evil.example/callback",
    "https://claude.ai.evil.example/api/mcp/auth_callback",
    "https://claude.ai/api/mcp/auth_callback/../../x",
    "https://claude.ai/api/mcp/auth_callback?next=https://evil.example",
    "http://claude.ai/api/mcp/auth_callback",
    "http://localhost.evil.example/callback",
    "http://localhost@evil.example/callback",
    "http://localhost:1@evil.example/callback",
    "https://localhost/callback",
    "javascript:alert(1)",
    "",
    7,
  ]) {
    const answer = await register([address]);
    assert.equal(answer.statusCode, 400, String(address));
    assert.equal(answer.json().error, "invalid_redirect_uri");
  }
  assert.equal((await register("http://localhost/callback")).statusCode, 400);
  assert.equal((await app.inject({ method: "POST", url: "/api/oauth/register" })).statusCode, 400);

  const ada = await person();
  const asked = await ask();
  for (const [name, value] of [
    ["redirect_uri", "https://evil.example/callback"],
    ["redirect_uri", "https://claude.ai/api/mcp/auth_callback"],
    ["redirect_uri", "http://localhost:3118/other"],
    ["redirect_uri", "http://127.0.0.1:3118/callback"],
    ["client_id", `${asked.request.client_id}x`],
    ["client_id", "claude"],
    ["code_challenge_method", "plain"],
    ["code_challenge", ""],
    ["response_type", "token"],
    ["resource", "https://other.example/mcp"],
  ] as const) {
    const answer = await approve(ada, { ...asked.request, [name]: value });
    assert.equal(answer.statusCode, 400, `${name}=${value}`);
    assert.equal(answer.json().error, "ASSISTANT_REFUSED");
  }

  // A program on the computer gets another port each time.
  const moved = { ...asked, request: { ...asked.request, redirect_uri: "http://localhost:9/callback" } };
  assert.equal((await allow(ada, moved)).port, "9");
  const hosted = await ask("https://claude.ai/api/mcp/auth_callback");
  assert.equal((await allow(ada, hosted)).hostname, "claude.ai");
});

// What each sends was read in its own source on 2027-01-02: where the answer goes, and what
// it adds. None of them was run here.
test("Connections — Codex, Gemini CLI, VS Code and OpenCode get in the way they ask", async (t) => {
  const { app, origin, person, approve, works, connections } = await setup(t);
  const ada = await person();
  const form = (url: string, fields: Record<string, string>) =>
    app.inject({
      method: "POST",
      url,
      headers: { "content-type": "application/x-www-form-urlencoded" },
      payload: new URLSearchParams(fields).toString(),
    });

  for (const { name, registers, answerTo, extra = {}, resource = `${origin}/mcp` } of [
    {
      name: "Codex",
      registers: ["http://127.0.0.1:51234/callback/a1b2c3"],
      answerTo: "http://127.0.0.1:51234/callback/a1b2c3",
    },
    {
      name: "Gemini CLI MCP Client",
      registers: ["http://localhost:40123/oauth/callback"],
      answerTo: "http://localhost:40123/oauth/callback",
      extra: { scope: "" },
    },
    {
      // The two websites are not let in, its address on the computer is.
      name: "Visual Studio Code",
      registers: [
        "https://insiders.vscode.dev/redirect",
        "https://vscode.dev/redirect",
        "http://127.0.0.1/",
        "http://127.0.0.1:33418/",
      ],
      answerTo: "http://127.0.0.1:33418/",
      extra: { client_uri: "https://code.visualstudio.com", application_type: "native" },
    },
    {
      name: "OpenCode",
      registers: ["http://127.0.0.1:19876/mcp/oauth/callback"],
      answerTo: "http://127.0.0.1:19876/mcp/oauth/callback",
      // Older assistants do not say what they want to reach.
      resource: "",
    },
  ]) {
    const registered = await app.inject({
      method: "POST",
      url: "/api/oauth/register",
      payload: {
        client_name: name,
        redirect_uris: registers,
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
        ...extra,
      },
    });
    assert.equal(registered.statusCode, 201, name);
    const client_id: string = registered.json().client_id;
    for (const address of registered.json().redirect_uris) {
      assert.match(address, /^http:\/\/(127\.0\.0\.1|localhost)[:/]/, name);
    }

    const code_verifier = randomBytes(32).toString("base64url");
    const answer = await approve(ada, {
      response_type: "code",
      client_id,
      redirect_uri: answerTo,
      code_challenge: createHash("sha256").update(code_verifier).digest("base64url"),
      code_challenge_method: "S256",
      state: "a-state",
      resource,
    });
    assert.equal(answer.statusCode, 200, `${name}: ${answer.body}`);
    const back = new URL(answer.json().data.continueTo);
    assert.equal(back.origin + back.pathname, answerTo);
    assert.equal(back.searchParams.get("iss"), origin);

    const shared = { client_id, ...(resource && { resource }) };
    const tokens = await form("/api/oauth/token", {
      ...shared,
      grant_type: "authorization_code",
      code: back.searchParams.get("code")!,
      redirect_uri: answerTo,
      code_verifier,
    });
    assert.equal(tokens.statusCode, 200, `${name}: ${tokens.body}`);
    assert.ok(await works(tokens.json().access_token), name);
    const renewed = await form("/api/oauth/token", {
      ...shared,
      grant_type: "refresh_token",
      refresh_token: tokens.json().refresh_token,
    });
    assert.ok(await works(renewed.json().access_token), name);
  }
  assert.equal((await connections(ada)).length, 4);
});

test("Connections — a name cannot hide or reorder what the person reads", async (t) => {
  const { app } = await setup(t);
  const register = async (client_name: unknown) =>
    (
      await app.inject({
        method: "POST",
        url: "/api/oauth/register",
        payload: { client_name, redirect_uris: [HERE] },
      })
    ).json().client_name;
  assert.equal(await register("  Claude\u202e\n\u200b Code "), "Claude Code");
  assert.equal(await register("\u200b"), "An assistant");
  assert.equal(await register({}), "An assistant");
  assert.equal((await register("x".repeat(500))).length, 60);
});

test("Connections — a code works once, for the one who asked, for five minutes", async (t) => {
  const { clock, person, ask, allow, redeem, works, connections } = await setup(t);
  const ada = await person();
  const asked = await ask();
  const back = await allow(ada, asked);

  const other = await ask();
  for (const changes of [
    { codeVerifier: random() + random() + random() },
    { clientInformation: other.client },
    { redirectUri: "http://localhost:9/callback" },
    { authorizationCode: `${back.searchParams.get("code")}x` },
  ]) {
    await assert.rejects(redeem(asked, back, changes), isRefusedAs("invalid_grant"));
  }
  await assert.rejects(
    redeem(asked, back, { resource: new URL("https://other.example/mcp") }),
    isRefusedAs("invalid_target"),
  );

  // Wrong tries do not spoil it for the right one. A second use ends everything.
  const tokens = await redeem(asked, back);
  assert.equal(await works(tokens.access_token), true);
  await assert.rejects(redeem(asked, back), isRefusedAs("invalid_grant"));
  assert.equal(await works(tokens.access_token), false);
  assert.deepEqual(await connections(ada), []);

  const both = await allow(ada, asked);
  const results = await Promise.allSettled([redeem(asked, both), redeem(asked, both)]);
  assert.ok(results.filter(({ status }) => status === "fulfilled").length <= 1);

  const late = await allow(ada, asked);
  clock.ahead = 6 * MINUTE;
  await assert.rejects(redeem(asked, late), isRefusedAs("invalid_grant"));
});

test("Connections — a lost answer does not sign anyone out, a stolen token does", async (t) => {
  const { clock, person, connect, renew, works } = await setup(t);
  const ada = await person();
  const { asked, tokens: first } = await connect(ada);

  clock.ahead += (ACCESS_LASTS_SECONDS + 1) * 1000;
  assert.equal(await works(first.access_token), false);

  // The server slept and the answer never arrived: much later, the old one still works.
  const lost = await renew(asked, first.refresh_token!);
  clock.ahead += 600 * MINUTE;
  const second = await renew(asked, first.refresh_token!);
  assert.equal(second.refresh_token, lost.refresh_token);
  assert.notEqual(second.refresh_token, first.refresh_token);

  // Two windows at the same moment both get on.
  const together = await Promise.all([
    renew(asked, second.refresh_token!),
    renew(asked, second.refresh_token!),
  ]);
  assert.equal(together[0].refresh_token, together[1].refresh_token);
  assert.equal(await works(together[0].access_token), true);
  assert.equal(await works(together[1].access_token), true);
  await renew(asked, second.refresh_token!);

  // Later the new one was used, so whoever brings the old one is somebody else.
  clock.ahead += 2 * MINUTE;
  assert.equal(await works(together[0].access_token), true);
  await assert.rejects(renew(asked, second.refresh_token!), isRefusedAs("invalid_grant"));
  assert.equal(await works(together[0].access_token), false);
  await assert.rejects(renew(asked, together[0].refresh_token!), isRefusedAs("invalid_grant"));
});

test("Connections — a refresh token belongs to one assistant and runs out unused", async (t) => {
  const { clock, person, connect, ask, renew } = await setup(t);
  const { asked, tokens } = await connect(await person());
  const other = await ask();
  await assert.rejects(renew(other, tokens.refresh_token!), isRefusedAs("invalid_grant"));
  await assert.rejects(renew(asked, tokens.access_token), isRefusedAs("invalid_grant"));
  const newer = await renew(asked, tokens.refresh_token!);
  clock.ahead = 91 * 24 * 60 * MINUTE;
  await assert.rejects(renew(asked, newer.refresh_token!), isRefusedAs("invalid_grant"));
});

test("Connections — each way of ending one works at once", async (t) => {
  const { app, call, person, ask, allow, redeem, renew, connect, works, connections } = await setup(t);
  const ada = await person();
  const eve = await person();

  const removed = await connect(ada);
  const [{ id }] = await connections(ada);
  const url = `/api/account/connections/${id}`;
  assert.equal((await call(eve.accessToken, "DELETE", url)).statusCode, 404);
  assert.equal(await works(removed.tokens.access_token), true);
  assert.equal((await call(ada.accessToken, "DELETE", url)).statusCode, 204);
  assert.equal(await works(removed.tokens.access_token), false);
  await assert.rejects(renew(removed.asked, removed.tokens.refresh_token!), isRefusedAs("invalid_grant"));

  const signedOut = await connect(ada);
  const revoke = (token: string) =>
    app.inject({
      method: "POST",
      url: "/api/oauth/revoke",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      payload: new URLSearchParams({ token }).toString(),
    });
  assert.equal((await revoke("nonsense")).statusCode, 200);
  assert.equal((await revoke(signedOut.tokens.refresh_token!)).statusCode, 200);
  assert.equal(await works(signedOut.tokens.access_token), false);

  // A new password also stops a code that was not used yet.
  const before = await connect(ada);
  const asked = await ask();
  const back = await allow(ada, asked);
  const changed = await call(ada.accessToken, "POST", "/api/account/password", {
    currentPassword: ada.password,
    newPassword: random(),
  });
  assert.equal(changed.json().data.endedConnections, 2);
  assert.equal(await works(before.tokens.access_token), false);
  await assert.rejects(redeem(asked, back), isRefusedAs("invalid_grant"));

  const member = await connect(eve);
  await prisma.workspaceMember.delete({
    where: { workspaceId_userId: { workspaceId: eve.workspaceId, userId: eve.userId } },
  });
  assert.equal(await works(member.tokens.access_token), false);
});

test("Connections — who may not say Allow", async (t) => {
  const { app, person, ask, approve } = await setup(t);
  const ada = await person();
  const eve = await person();
  const demo = await person("demo.devforge.test");
  const { request } = await ask();

  const nobody = await app.inject({
    method: "POST",
    url: "/api/oauth/approve",
    payload: { workspaceId: ada.workspaceId, request },
  });
  assert.equal(nobody.statusCode, 401);
  assert.equal((await approve(eve, request, ada.workspaceId)).statusCode, 404);
  assert.equal((await approve(demo, request)).statusCode, 403);

  // Signed out elsewhere, but with an access token that has some minutes left.
  await prisma.session.updateMany({ where: { userId: ada.userId }, data: { status: "REVOKED" } });
  assert.equal((await approve(ada, request)).statusCode, 401);
});

test("Connections — connecting again replaces, and there is a limit", async (t) => {
  const { person, ask, allow, redeem, approve, works, connections } = await setup(t);
  const ada = await person();
  const asked = await ask();
  const old = await redeem(asked, await allow(ada, asked));
  const renewed = await redeem(asked, await allow(ada, asked));
  assert.equal(await works(old.access_token), false);
  assert.equal(await works(renewed.access_token), true);
  assert.equal((await connections(ada)).length, 1);

  await prisma.connection.createMany({
    data: Array.from({ length: MAX_CONNECTIONS_PER_PERSON - 1 }, () => ({
      workspaceId: ada.workspaceId,
      userId: ada.userId,
      clientName: "Other",
      clientHash: random(),
      redirectUri: HERE,
      codeChallenge: "",
      generation: 1,
      expiresAt: new Date(Date.now() + MINUTE),
    })),
  });
  const refused = await approve(ada, (await ask()).request);
  assert.equal(refused.json().error, "TOO_MANY_CONNECTIONS");
});
