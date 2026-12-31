import assert from "node:assert/strict";
import test from "node:test";

import {
  buildPath,
  isRouteId,
  parseRoute,
  type AppRoute,
} from "../services/routes.ts";

const NOT_FOUND: AppRoute = { kind: "not-found" };

test("@devforge/web: Routes — each address shape parses to its route", () => {
  assert.deepEqual(parseRoute("/"), { kind: "home" });
  assert.deepEqual(parseRoute("/workspaces"), { kind: "workspaces" });
  assert.deepEqual(parseRoute("/workspaces/ws1"), NOT_FOUND);
  assert.deepEqual(parseRoute("/w/ws1"), { kind: "workspace", workspaceId: "ws1" });
  assert.deepEqual(parseRoute("/w/ws1/delivery"), { kind: "delivery", workspaceId: "ws1" });
  assert.deepEqual(parseRoute("/w/ws1/decisions"), { kind: "decisions", workspaceId: "ws1" });
  assert.deepEqual(parseRoute("/w/ws1/github"), { kind: "github", workspaceId: "ws1" });
  assert.deepEqual(parseRoute("/w/ws1/github/x"), NOT_FOUND);
  assert.deepEqual(parseRoute("/w/ws1/claude"), { kind: "claude", workspaceId: "ws1" });
  assert.deepEqual(parseRoute("/w/ws1/decisions/new"), {
    kind: "new-decision",
    workspaceId: "ws1",
  });
  assert.deepEqual(parseRoute("/w/ws1/decisions/d1/x"), NOT_FOUND);
  assert.deepEqual(parseRoute("/w/ws1/decisions/a%2Fb"), NOT_FOUND);
  assert.deepEqual(parseRoute("/w/ws1/deliveries"), NOT_FOUND);
  assert.deepEqual(parseRoute("/w/ws1/delivery/x"), NOT_FOUND);
  assert.deepEqual(parseRoute("/w/ws1/p/pr2"), {
    kind: "project",
    workspaceId: "ws1",
    projectId: "pr2",
  });
  assert.deepEqual(parseRoute("/w/ws1/p/pr2/standing/x"), NOT_FOUND);
  assert.deepEqual(parseRoute("/w/ws1/p/pr2/items"), NOT_FOUND);
  assert.deepEqual(parseRoute("/w/ws1/p/pr2/items/it3"), {
    kind: "work-item",
    workspaceId: "ws1",
    projectId: "pr2",
    itemId: "it3",
  });
});

test("@devforge/web: Routes — the account screens have their own addresses", () => {
  assert.deepEqual(parseRoute("/sign-in"), { kind: "sign-in" });
  assert.deepEqual(parseRoute("/register"), { kind: "register" });
  assert.deepEqual(parseRoute("/sign-in/"), { kind: "sign-in" });

  assert.equal(buildPath({ kind: "sign-in" }), "/sign-in");
  assert.equal(buildPath({ kind: "register" }), "/register");

  // Only these exact words: nothing nested, nothing close.
  for (const pathname of ["/sign-in/x", "/signin", "/Sign-In", "/register/x", "/login"]) {
    assert.deepEqual(parseRoute(pathname), NOT_FOUND, `"${pathname}" should be not-found`);
  }
});

test("@devforge/web: Routes — real id formats (cuid and uuid) are accepted", () => {
  const cuid = "cmgx1k2l30000abcd1234efgh";
  const uuid = "3f2b8c1e-9a4d-4e7b-8c55-0d6f1a2b3c4d";

  assert.deepEqual(parseRoute(`/w/${cuid}/p/${uuid}`), {
    kind: "project",
    workspaceId: cuid,
    projectId: uuid,
  });
});

test("@devforge/web: Routes — build and parse round-trip", () => {
  const routes: AppRoute[] = [
    { kind: "home" },
    { kind: "workspaces" },
    { kind: "sign-in" },
    { kind: "register" },
    { kind: "authorize" },
    { kind: "workspace", workspaceId: "ws_1" },
    { kind: "search", workspaceId: "ws_1" },
    { kind: "overview", workspaceId: "ws_1" },
    { kind: "my-work", workspaceId: "ws_1" },
    { kind: "delivery", workspaceId: "ws_1" },
    { kind: "decisions", workspaceId: "ws_1" },
    { kind: "github", workspaceId: "ws_1" },
    { kind: "claude", workspaceId: "ws_1" },
    { kind: "new-decision", workspaceId: "ws_1" },
    { kind: "decision", workspaceId: "ws_1", decisionId: "d-4" },
    { kind: "project", workspaceId: "ws_1", projectId: "pr-2" },
    { kind: "project-standing", workspaceId: "ws_1", projectId: "pr-2" },
    { kind: "work-item", workspaceId: "ws_1", projectId: "pr-2", itemId: "IT3" },
  ];

  for (const route of routes) {
    assert.deepEqual(parseRoute(buildPath(route)), route);
  }

  assert.equal(buildPath({ kind: "home" }), "/");
  assert.equal(
    buildPath({ kind: "project", workspaceId: "a", projectId: "b" }),
    "/w/a/p/b",
  );
});

test("@devforge/web: Routes — one trailing slash is tolerated, the canonical form has none", () => {
  assert.deepEqual(parseRoute("/w/ws1/"), { kind: "workspace", workspaceId: "ws1" });
  assert.deepEqual(parseRoute("/w/ws1/p/pr2/"), {
    kind: "project",
    workspaceId: "ws1",
    projectId: "pr2",
  });

  assert.equal(buildPath({ kind: "workspace", workspaceId: "ws1" }), "/w/ws1");

  // Two slashes is an empty segment, not a trailing slash.
  assert.deepEqual(parseRoute("/w/ws1//"), NOT_FOUND);
});

test("@devforge/web: Routes — anything that is not exactly a known shape is not-found", () => {
  const unknown = [
    "",
    "w/ws1",
    "/w",
    "/w/",
    "/W/ws1",
    "/workspaces/ws1",
    "/w/ws1/p",
    "/w/ws1/p/",
    "/w/ws1/projects/pr2",
    "/w/ws1/p/pr2/items",
    "/w/ws1/p/pr2/items/",
    "/w/ws1/p/pr2/item/it3",
    "/w/ws1/p/pr2/items/it3/extra",
    "/w/ws1/p/pr2/extra",
    "/w/ws1/extra",
    "//w/ws1",
    "/w//p/pr2",
    "/w/ws1//p/pr2",
    "/index.html",
    "/api/health",
  ];

  for (const pathname of unknown) {
    assert.deepEqual(parseRoute(pathname), NOT_FOUND, `"${pathname}" should be not-found`);
  }
});

test("@devforge/web: Routes — ids with anything but letters, digits, _ and - are refused", () => {
  const bad = [
    "a.b",
    "..",
    ".",
    "a b",
    "a%20b",
    "%2e%2e",
    "a%2Fb",
    "a%2fb",
    "%41",
    "a\\b",
    "a?b",
    "a#b",
    "a;b",
    "<script>",
    "ünï",
    "a".repeat(65),
  ];

  for (const id of bad) {
    assert.equal(isRouteId(id), false, `"${id}" should not be an id`);
    assert.deepEqual(parseRoute(`/w/${id}`), NOT_FOUND, `/w/${id}`);
    assert.deepEqual(parseRoute(`/w/ok/p/${id}`), NOT_FOUND, `/w/ok/p/${id}`);
    assert.deepEqual(
      parseRoute(`/w/ok/p/ok/items/${id}`),
      NOT_FOUND,
      `/w/ok/p/ok/items/${id}`,
    );
  }

  // The longest allowed id is 64 characters.
  assert.equal(isRouteId("a".repeat(64)), true);
  assert.equal(isRouteId(""), false);
});

test("@devforge/web: Routes — the parser takes a pathname, so a query or fragment is not part of an id", () => {
  assert.deepEqual(parseRoute("/w/ws1?invite=abc"), NOT_FOUND);
  assert.deepEqual(parseRoute("/w/ws1#top"), NOT_FOUND);
});

test("@devforge/web: Routes — building an address from an unsafe id throws instead of making a dead link", () => {
  assert.throws(() => buildPath({ kind: "workspace", workspaceId: "a/b" }));
  assert.throws(() => buildPath({ kind: "workspace", workspaceId: "" }));
  assert.throws(() =>
    buildPath({ kind: "project", workspaceId: "ok", projectId: "../x" }),
  );
  assert.throws(() =>
    buildPath({
      kind: "work-item",
      workspaceId: "ok",
      projectId: "ok",
      itemId: "a b",
    }),
  );
});

test("@devforge/web: Routes — not-found has no address of its own and maps to home", () => {
  assert.equal(buildPath(NOT_FOUND), "/");
});
