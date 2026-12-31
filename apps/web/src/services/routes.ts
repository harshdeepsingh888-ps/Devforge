/*
 * The app's addresses, as pure functions. No React, no window, so they are
 * testable under node --test like the other service modules.
 *
 *   /                                      the landing page, signed in or not
 *   /workspaces                            choosing a workspace
 *   /sign-in, /register                    the account screen, in either mode
 *   /authorize?client_id=...               an assistant asks to be let in
 *   /w/<workspaceId>                       a workspace
 *   /w/<workspaceId>/search?q=...          everything written in it
 *   /w/<workspaceId>/overview              where every project stands
 *   /w/<workspaceId>/my-work               what the signed-in person has to do
 *   /w/<workspaceId>/delivery              what the workspace released
 *   /w/<workspaceId>/decisions             what the workspace decided
 *   /w/<workspaceId>/decisions/new         writing a decision
 *   /w/<workspaceId>/decisions/<decisionId>   one decision
 *   /w/<workspaceId>/github                the repositories it hears from
 *   /w/<workspaceId>/claude                connecting Claude to it
 *   /w/<workspaceId>/p/<projectId>         a project
 *   /w/<workspaceId>/p/<projectId>/standing   where that project stands
 *   /w/<workspaceId>/p/<projectId>/items/<itemId>   a work item
 *
 * An address is only a hint about what the user wants to see. Whether they
 * may see it is decided by the server, never by anything in this file.
 */

export type AppRoute =
  | { kind: "home" }
  | { kind: "workspaces" }
  | { kind: "sign-in" }
  | { kind: "register" }
  | { kind: "authorize" }
  | { kind: "workspace"; workspaceId: string }
  | { kind: "search"; workspaceId: string }
  | { kind: "overview"; workspaceId: string }
  | { kind: "my-work"; workspaceId: string }
  | { kind: "delivery"; workspaceId: string }
  | { kind: "decisions"; workspaceId: string }
  | { kind: "github"; workspaceId: string }
  | { kind: "claude"; workspaceId: string }
  | { kind: "new-decision"; workspaceId: string }
  | { kind: "decision"; workspaceId: string; decisionId: string }
  | { kind: "project"; workspaceId: string; projectId: string }
  | { kind: "project-standing"; workspaceId: string; projectId: string }
  | {
      kind: "work-item";
      workspaceId: string;
      projectId: string;
      itemId: string;
    }
  | { kind: "not-found" };

/**
 * What an id may look like inside an address. Ids are cuids in the database
 * and UUIDs in the in-memory store, so this is a safe character set rather
 * than one of those formats. It deliberately excludes "%", ".", "/" and
 * everything else with a meaning in a URL: ids never need escaping, so the
 * router never decodes anything, and "%2e%2e" or "a%2Fb" are simply not ids.
 */
export const ROUTE_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

export function isRouteId(value: string): boolean {
  return ROUTE_ID_PATTERN.test(value);
}

const NOT_FOUND: AppRoute = { kind: "not-found" };

/**
 * Reads a location's pathname (no query string, no fragment). Anything that
 * is not exactly one of the shapes above is "not-found": an unknown prefix,
 * an extra segment, an empty segment ("//"), an id with unsafe characters.
 * A single trailing slash is tolerated; the canonical form has none.
 */
export function parseRoute(pathname: string): AppRoute {
  if (!pathname.startsWith("/")) {
    return NOT_FOUND;
  }

  const trimmed =
    pathname.length > 1 && pathname.endsWith("/")
      ? pathname.slice(0, -1)
      : pathname;

  if (trimmed === "/") {
    return { kind: "home" };
  }

  if (trimmed === "/workspaces") {
    return { kind: "workspaces" };
  }

  if (trimmed === "/sign-in") {
    return { kind: "sign-in" };
  }

  if (trimmed === "/register") {
    return { kind: "register" };
  }

  if (trimmed === "/authorize") {
    return { kind: "authorize" };
  }

  const segments = trimmed.slice(1).split("/");

  // An empty segment ("//") needs no check of its own: it is neither a
  // literal nor an id, so every shape below refuses it.
  if (segments[0] !== "w") {
    return NOT_FOUND;
  }

  const [, workspaceId, section, projectId, itemsLiteral, itemId] =
    segments;

  if (segments.length === 2 && isRouteId(workspaceId)) {
    return { kind: "workspace", workspaceId };
  }

  if (
    segments.length === 3 &&
    (section === "search" ||
      section === "overview" ||
      section === "my-work" ||
      section === "delivery" ||
      section === "decisions" ||
      section === "github" ||
      section === "claude") &&
    isRouteId(workspaceId)
  ) {
    return { kind: section, workspaceId };
  }

  if (
    segments.length === 4 &&
    section === "decisions" &&
    isRouteId(workspaceId) &&
    isRouteId(segments[3]!)
  ) {
    // No id is this short, so the word cannot hide a decision.
    return segments[3] === "new"
      ? { kind: "new-decision", workspaceId }
      : { kind: "decision", workspaceId, decisionId: segments[3]! };
  }

  if (
    segments.length === 4 &&
    section === "p" &&
    isRouteId(workspaceId) &&
    isRouteId(projectId)
  ) {
    return { kind: "project", workspaceId, projectId };
  }

  if (
    segments.length === 5 &&
    section === "p" &&
    itemsLiteral === "standing" &&
    isRouteId(workspaceId) &&
    isRouteId(projectId)
  ) {
    return { kind: "project-standing", workspaceId, projectId };
  }

  if (
    segments.length === 6 &&
    section === "p" &&
    itemsLiteral === "items" &&
    isRouteId(workspaceId) &&
    isRouteId(projectId) &&
    isRouteId(itemId)
  ) {
    return { kind: "work-item", workspaceId, projectId, itemId };
  }

  return NOT_FOUND;
}

/**
 * The canonical pathname for a route. "not-found" has no address of its own
 * and maps to home. An id that parseRoute would refuse throws: producing an
 * address that cannot be opened again is a bug, not something to hide.
 */
export function buildPath(route: AppRoute): string {
  switch (route.kind) {
    case "home":
    case "not-found":
      return "/";
    case "workspaces":
      return "/workspaces";
    case "sign-in":
      return "/sign-in";
    case "register":
      return "/register";
    case "authorize":
      return "/authorize";
    case "workspace":
      return `/w/${requireId(route.workspaceId)}`;
    case "search":
    case "overview":
    case "my-work":
    case "delivery":
    case "decisions":
    case "github":
    case "claude":
      return `/w/${requireId(route.workspaceId)}/${route.kind}`;
    case "new-decision":
      return `/w/${requireId(route.workspaceId)}/decisions/new`;
    case "decision":
      return `/w/${requireId(route.workspaceId)}/decisions/${requireId(route.decisionId)}`;
    case "project":
      return `/w/${requireId(route.workspaceId)}/p/${requireId(route.projectId)}`;
    case "project-standing":
      return `/w/${requireId(route.workspaceId)}/p/${requireId(route.projectId)}/standing`;
    case "work-item":
      return `/w/${requireId(route.workspaceId)}/p/${requireId(route.projectId)}/items/${requireId(route.itemId)}`;
  }
}

function requireId(value: string): string {
  if (!isRouteId(value)) {
    throw new Error("Cannot build an address from an id with unsafe characters.");
  }

  return value;
}
