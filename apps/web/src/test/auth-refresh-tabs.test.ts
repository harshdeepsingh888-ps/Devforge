import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";

type ApiClient = typeof import("../services/api-client.ts");

/** The app as it runs in one more browser tab: its own memory, shared storage. */
async function openTab(name: string): Promise<ApiClient & { signOuts: () => number }> {
  const url = new URL(`../services/api-client.ts?tab=${name}`, import.meta.url);
  const tab = (await import(url.href)) as ApiClient;
  let signOuts = 0;
  tab.onAuthRevoked(() => {
    signOuts += 1;
  });
  return { ...tab, signOuts: () => signOuts };
}

const originalFetch = globalThis.fetch;
const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");

/** Browser storage and, unless the browser is old, the Web Locks API. */
function setupBrowser({ locks }: { locks: boolean }) {
  const store = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    writable: true,
    value: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
    },
  });

  let queue: Promise<unknown> = Promise.resolve();
  const request = (_name: string, task: () => Promise<unknown>) => {
    const result = queue.then(task);
    queue = result.catch(() => undefined);
    return result;
  };
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: locks ? { locks: { request } } : {},
  });
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/** A server whose refresh tokens work once, like the real one. */
function setupServer(
  options: {
    onRefresh?: () => Response | Promise<Response> | undefined;
    acceptedAfterMs?: number;
    rejectedAfterMs?: number;
  } = {},
) {
  const { acceptedAfterMs = 10, rejectedAfterMs = 20 } = options;
  const server = { accessToken: "access-0", refreshToken: "refresh-0", refreshes: 0 };

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input) !== "/api/auth/refresh") {
      const sent = new Headers(init?.headers).get("Authorization");
      await new Promise((resolve) => setTimeout(resolve, 5));
      // The first access token has expired, so it never works.
      return sent !== "Bearer access-0" && sent === `Bearer ${server.accessToken}`
        ? json(200, { data: "ok" })
        : json(401, { error: "UNAUTHORIZED", message: "Token expired" });
    }

    server.refreshes += 1;
    const attempt = server.refreshes;
    const { refreshToken } = JSON.parse(String(init?.body));
    const override = await options.onRefresh?.();
    if (override) return override;

    const accepted = refreshToken === server.refreshToken;
    if (accepted) {
      server.accessToken = `access-${attempt}`;
      server.refreshToken = `refresh-${attempt}`;
    }
    const answer = { accessToken: server.accessToken, refreshToken: server.refreshToken };
    await new Promise((resolve) => setTimeout(resolve, accepted ? acceptedAfterMs : rejectedAfterMs));
    return accepted
      ? json(200, answer)
      : json(401, { error: "INVALID_REFRESH_TOKEN", message: "Invalid refresh token." });
  }) as typeof globalThis.fetch;

  return server;
}

beforeEach(() => setupBrowser({ locks: true }));

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalNavigator) {
    Object.defineProperty(globalThis, "navigator", originalNavigator);
  }
});

for (const locks of [true, false]) {
  test(`two tabs whose sign-in expires together both stay signed in (${locks ? "with" : "without"} Web Locks)`, async () => {
    setupBrowser({ locks });
    const server = setupServer();
    const [first, second] = [await openTab(`a-${locks}`), await openTab(`b-${locks}`)];
    first.setStoredToken("access-0");
    first.setStoredRefreshToken("refresh-0");

    assert.deepEqual(
      await Promise.all([first.apiFetch("/api/workspaces"), second.apiFetch("/api/workspaces")]),
      ["ok", "ok"],
    );

    assert.equal(first.getStoredToken(), server.accessToken);
    assert.equal(first.getStoredRefreshToken(), server.refreshToken);
    assert.equal(first.signOuts() + second.signOuts(), 0);
    // With a lock the second tab waits and takes over the first one's tokens.
    if (locks) assert.equal(server.refreshes, 1);
  });
}

test("without Web Locks, a tab that is refused first waits for the other tab's new tokens", async () => {
  setupBrowser({ locks: false });
  const server = setupServer({ acceptedAfterMs: 150, rejectedAfterMs: 5 });
  const [first, second] = [await openTab("f"), await openTab("g")];
  first.setStoredToken("access-0");
  first.setStoredRefreshToken("refresh-0");

  assert.deepEqual(
    await Promise.all([first.apiFetch("/api/workspaces"), second.apiFetch("/api/workspaces")]),
    ["ok", "ok"],
  );

  assert.equal(server.refreshes, 2);
  assert.equal(first.getStoredRefreshToken(), server.refreshToken);
  assert.equal(first.signOuts() + second.signOuts(), 0);
});

test("a refresh that finishes after signing out elsewhere does not restore the sign-in", async () => {
  const other = await openTab("h");
  setupServer({
    onRefresh: () => {
      other.clearStoredTokens();
      return undefined;
    },
  });
  const tab = await openTab("i");
  tab.setStoredToken("access-0");
  tab.setStoredRefreshToken("refresh-0");

  await assert.rejects(tab.apiFetch("/api/workspaces"), { statusCode: 401 });

  assert.equal(tab.getStoredToken(), null);
  assert.equal(tab.getStoredRefreshToken(), null);
  assert.equal(tab.signOuts(), 1);
});

for (const [name, onRefresh, status] of [
  ["the server is waking up (502)", () => new Response("<html>Bad gateway</html>", { status: 502 }), 502],
  ["there were too many requests (429)", () => json(429, { error: "RATE_LIMIT_EXCEEDED", message: "Too many requests." }), 429],
  ["the network is down", () => Promise.reject(new TypeError("Failed to fetch")), undefined],
] as const) {
  test(`a refresh that fails because ${name} does not sign anyone out`, async () => {
    setupServer({ onRefresh });
    const tab = await openTab(`c-${status}`);
    tab.setStoredToken("access-0");
    tab.setStoredRefreshToken("refresh-0");

    // The caller hears the real reason, not "you are signed out" (401).
    await assert.rejects(tab.apiFetch("/api/workspaces"), (error: { statusCode?: number }) => {
      assert.equal(error.statusCode, status);
      return true;
    });

    assert.equal(tab.getStoredToken(), "access-0");
    assert.equal(tab.getStoredRefreshToken(), "refresh-0");
    assert.equal(tab.signOuts(), 0);
  });
}

test("a tab that waited while another one signed out does not bring the session back", async () => {
  const server = setupServer({
    onRefresh: () => json(401, { error: "SESSION_REVOKED", message: "Session has been revoked." }),
  });
  const [first, second] = [await openTab("d"), await openTab("e")];
  first.setStoredToken("access-0");
  first.setStoredRefreshToken("refresh-0");

  const results = await Promise.allSettled([
    first.apiFetch("/api/workspaces"),
    second.apiFetch("/api/workspaces"),
  ]);

  assert.deepEqual(results.map((result) => result.status), ["rejected", "rejected"]);
  assert.equal(first.getStoredToken(), null);
  assert.equal(first.getStoredRefreshToken(), null);
  assert.deepEqual([first.signOuts(), second.signOuts()], [1, 1]);
  assert.equal(server.refreshes, 1);
});
