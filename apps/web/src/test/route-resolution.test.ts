import assert from "node:assert/strict";
import test from "node:test";

import { resolveView } from "../services/route-resolution.ts";
import type { AppRoute } from "../services/routes.ts";

const WS_A = { id: "ws-a" };
const WS_B = { id: "ws-b" };
const ACTIVE_1 = { id: "pr-1", status: "ACTIVE" };
const ACTIVE_2 = { id: "pr-2", status: "ACTIVE" };
const ARCHIVED = { id: "pr-old", status: "ARCHIVED" };

function resolve(
  route: AppRoute,
  options: {
    workspaces?: Array<{ id: string }>;
    projects?: Array<{ id: string; status: string }>;
    projectsLoadedFor?: string | null;
  } = {},
) {
  return resolveView({
    route,
    workspaces: options.workspaces ?? [WS_A, WS_B],
    projects: options.projects ?? [ACTIVE_1, ACTIVE_2],
    projectsLoadedFor:
      options.projectsLoadedFor === undefined ? "ws-a" : options.projectsLoadedFor,
  });
}

test("@devforge/web: Route resolution — the workspace picker never selects a workspace by itself", () => {
  // "home" is here for an invitation; without one App shows the landing page.
  for (const kind of ["workspaces", "home"] as const) {
    assert.deepEqual(resolve({ kind }), { view: "workspaces" });
    // Even with exactly one workspace.
    assert.deepEqual(resolve({ kind }, { workspaces: [WS_A] }), { view: "workspaces" });
  }
});

test("@devforge/web: Route resolution — a signed-in user on an account screen is sent to their workspaces", () => {
  for (const kind of ["sign-in", "register"] as const) {
    assert.deepEqual(resolve({ kind }), {
      view: "redirect",
      to: { kind: "workspaces" },
    });
  }
});

test("@devforge/web: Route resolution — an unknown address is not-found", () => {
  assert.deepEqual(resolve({ kind: "not-found" }), {
    view: "not-found",
    reason: "address",
  });
});

test("@devforge/web: Route resolution — a workspace the user does not have looks the same whether or not it exists", () => {
  const route: AppRoute = { kind: "workspace", workspaceId: "someone-elses" };

  assert.deepEqual(resolve(route), { view: "not-found", reason: "workspace" });
  // And a project under it, even one whose id the user's list happens to contain.
  assert.deepEqual(
    resolve({
      kind: "project",
      workspaceId: "someone-elses",
      projectId: ACTIVE_1.id,
    }),
    { view: "not-found", reason: "workspace" },
  );
});

test("@devforge/web: Route resolution — waits while the workspace's projects are not loaded", () => {
  const route: AppRoute = { kind: "workspace", workspaceId: "ws-a" };

  assert.deepEqual(resolve(route, { projectsLoadedFor: null }), { view: "loading" });
  assert.deepEqual(
    resolve({ kind: "project", workspaceId: "ws-a", projectId: "pr-1" }, {
      projectsLoadedFor: null,
    }),
    { view: "loading" },
  );
});

test("@devforge/web: Route resolution — projects of another workspace are never read as this one's", () => {
  // Navigating from ws-b to ws-a: the list in memory is still ws-b's. A
  // project id from that stale list must not open under ws-a, and the screen
  // must wait rather than flash "not found".
  const result = resolve(
    { kind: "project", workspaceId: "ws-a", projectId: "pr-1" },
    { projectsLoadedFor: "ws-b" },
  );

  assert.deepEqual(result, { view: "loading" });
});

test("@devforge/web: Route resolution — a workspace address redirects to its first active project", () => {
  assert.deepEqual(
    resolve(
      { kind: "workspace", workspaceId: "ws-a" },
      { projects: [ARCHIVED, ACTIVE_2, ACTIVE_1] },
    ),
    {
      view: "redirect",
      to: { kind: "project", workspaceId: "ws-a", projectId: "pr-2" },
    },
  );
});

test("@devforge/web: Route resolution — a workspace with no active project shows the project gate", () => {
  const route: AppRoute = { kind: "workspace", workspaceId: "ws-a" };

  assert.deepEqual(resolve(route, { projects: [] }), {
    view: "project-gate",
    workspace: WS_A,
  });
  assert.deepEqual(resolve(route, { projects: [ARCHIVED] }), {
    view: "project-gate",
    workspace: WS_A,
  });
});

test("@devforge/web: Route resolution — a project address opens that project, including an archived one", () => {
  assert.deepEqual(
    resolve({ kind: "project", workspaceId: "ws-a", projectId: "pr-2" }),
    { view: "app", workspace: WS_A, project: ACTIVE_2 },
  );
  assert.deepEqual(
    resolve(
      { kind: "project", workspaceId: "ws-a", projectId: "pr-old" },
      { projects: [ACTIVE_1, ARCHIVED] },
    ),
    { view: "app", workspace: WS_A, project: ARCHIVED },
  );
});

test("@devforge/web: Route resolution — a project that is not in this workspace is not-found", () => {
  assert.deepEqual(
    resolve({ kind: "project", workspaceId: "ws-a", projectId: "nope" }),
    { view: "not-found", reason: "project" },
  );
  // An empty project list gives the same answer as a missing id.
  assert.deepEqual(
    resolve(
      { kind: "project", workspaceId: "ws-a", projectId: "pr-1" },
      { projects: [] },
    ),
    { view: "not-found", reason: "project" },
  );
});

test("@devforge/web: Route resolution — a work-item address opens its project (the item is checked against the project's own items later)", () => {
  assert.deepEqual(
    resolve({
      kind: "work-item",
      workspaceId: "ws-a",
      projectId: "pr-1",
      itemId: "it-9",
    }),
    { view: "app", workspace: WS_A, project: ACTIVE_1 },
  );
  assert.deepEqual(
    resolve({
      kind: "work-item",
      workspaceId: "ws-a",
      projectId: "missing",
      itemId: "it-9",
    }),
    { view: "not-found", reason: "project" },
  );
});

test("@devforge/web: Route resolution — a project with no status counts as active", () => {
  const noStatus = { id: "pr-x" };

  assert.deepEqual(
    resolveView({
      route: { kind: "workspace", workspaceId: "ws-a" },
      workspaces: [WS_A],
      projects: [noStatus],
      projectsLoadedFor: "ws-a",
    }),
    {
      view: "redirect",
      to: { kind: "project", workspaceId: "ws-a", projectId: "pr-x" },
    },
  );
});

test("@devforge/web: Route resolution — delivery and decisions open without a project, but only in a workspace the user has", () => {
  const route: AppRoute = { kind: "delivery", workspaceId: "ws-a" };

  assert.deepEqual(resolve(route), { view: "workspace-page", workspace: WS_A });
  assert.deepEqual(resolve(route, { projects: [] }), { view: "workspace-page", workspace: WS_A });
  // The sidebar lists projects, so it waits for them.
  assert.deepEqual(resolve(route, { projectsLoadedFor: null }), { view: "loading" });
  assert.deepEqual(resolve({ kind: "decision", workspaceId: "ws-a", decisionId: "d1" }), {
    view: "workspace-page",
    workspace: WS_A,
  });
  assert.deepEqual(resolve({ kind: "search", workspaceId: "ws-a" }), {
    view: "workspace-page",
    workspace: WS_A,
  });
  assert.deepEqual(resolve({ kind: "overview", workspaceId: "ws-a" }), {
    view: "workspace-page",
    workspace: WS_A,
  });
  assert.deepEqual(resolve({ kind: "my-work", workspaceId: "ws-a" }), {
    view: "workspace-page",
    workspace: WS_A,
  });
  assert.deepEqual(resolve({ kind: "github", workspaceId: "ws-a" }), {
    view: "workspace-page",
    workspace: WS_A,
  });
  assert.deepEqual(resolve({ kind: "claude", workspaceId: "ws-a" }), {
    view: "workspace-page",
    workspace: WS_A,
  });
  assert.deepEqual(resolve({ kind: "delivery", workspaceId: "someone-elses" }), {
    view: "not-found",
    reason: "workspace",
  });
});
