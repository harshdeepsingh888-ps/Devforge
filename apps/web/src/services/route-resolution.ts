/*
 * Decides what the app shows for an address, given what has been loaded.
 * Pure, so every case is testable under node --test; App.tsx only renders
 * the decision.
 *
 * The address is a hint, never a grant. A workspace or project is "found"
 * only if it is in the lists the server returned for this user, so an id
 * that does not exist and an id the user may not see take the same path and
 * show the same message.
 */

import type { AppRoute } from "./routes.ts";

export type NotFoundReason = "address" | "workspace" | "project";

export type ViewDecision<W, P> =
  /** The workspace picker. */
  | { view: "workspaces" }
  /** "Let Claude in?", asked before any workspace is open. */
  | { view: "authorize" }
  /** One safe message for: no such page, no such workspace, no such project. */
  | { view: "not-found"; reason: NotFoundReason }
  /** The data this address needs has not arrived yet. */
  | { view: "loading" }
  /** The address should be replaced by a better one, then re-resolved. */
  | { view: "redirect"; to: AppRoute }
  /** The workspace has no active project to open. */
  | { view: "project-gate"; workspace: W }
  /** Delivery, decisions or GitHub: a screen of the workspace, not of one project. */
  | { view: "workspace-page"; workspace: W }
  | { view: "app"; workspace: W; project: P };

export interface ResolveViewInput<W, P> {
  route: AppRoute;
  workspaces: readonly W[];
  /** The projects of the workspace named by `projectsLoadedFor`, and no other. */
  projects: readonly P[];
  /**
   * The workspace id `projects` belongs to, or null when none are loaded.
   * Without it, the previous workspace's projects would be read as this
   * one's during the render before the new list arrives.
   */
  projectsLoadedFor: string | null;
}

export function resolveView<
  W extends { id: string },
  P extends { id: string; status?: string },
>(input: ResolveViewInput<W, P>): ViewDecision<W, P> {
  const { route, workspaces, projects, projectsLoadedFor } = input;

  // The bare address gets here only with an invitation, which is answered in
  // the picker. Otherwise App shows the landing page before anything is loaded.
  if (route.kind === "workspaces" || route.kind === "home") {
    return { view: "workspaces" };
  }

  if (route.kind === "authorize") {
    return { view: "authorize" };
  }

  // The account screens are for people who are not signed in. Someone who
  // is, and lands on one (signing in from it, an old bookmark), goes to
  // their workspaces.
  if (route.kind === "sign-in" || route.kind === "register") {
    return { view: "redirect", to: { kind: "workspaces" } };
  }

  if (route.kind === "not-found") {
    return { view: "not-found", reason: "address" };
  }

  const workspace = workspaces.find((item) => item.id === route.workspaceId);

  if (!workspace) {
    return { view: "not-found", reason: "workspace" };
  }

  if (projectsLoadedFor !== workspace.id) {
    return { view: "loading" };
  }

  if (
    route.kind === "search" ||
    route.kind === "overview" ||
    route.kind === "my-work" ||
    route.kind === "delivery" ||
    route.kind === "decisions" ||
    route.kind === "github" ||
    route.kind === "claude" ||
    route.kind === "new-decision" ||
    route.kind === "decision"
  ) {
    return { view: "workspace-page", workspace };
  }

  if (route.kind === "workspace") {
    // A project with no status counts as active, as it always has.
    const firstActive = projects.find((item) => item.status !== "ARCHIVED");

    return firstActive
      ? {
          view: "redirect",
          to: {
            kind: "project",
            workspaceId: workspace.id,
            projectId: firstActive.id,
          },
        }
      : { view: "project-gate", workspace };
  }

  // A project address, or a work-item address. Both open the project; the
  // item part is looked up later, against the project's own items.
  const project = projects.find((item) => item.id === route.projectId);

  return project
    ? { view: "app", workspace, project }
    : { view: "not-found", reason: "project" };
}
