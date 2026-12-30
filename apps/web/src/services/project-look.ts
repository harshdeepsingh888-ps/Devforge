/* How a project is looked at, in the query of its address. A reload, the back button
   and a shared link then show the same. No React. */

import type { WorkItemPriority, WorkItemType } from "../types/api.types.ts";
import type { ItemFilters } from "./board.ts";

export type ProjectView = "BOARD" | "LIST" | "IDEAS";

export interface ProjectLook {
  view: ProjectView;
  filters: ItemFilters;
}

const VIEWS: readonly ProjectView[] = ["BOARD", "LIST", "IDEAS"];
const TYPES: readonly WorkItemType[] = ["EPIC", "FEATURE", "TASK", "BUG"];
const PRIORITIES: readonly WorkItemPriority[] = ["LOW", "MEDIUM", "HIGH", "URGENT"];

/** An address can be typed or old, so what is not known is left out. */
function known<T extends string>(params: URLSearchParams, name: string, all: readonly T[]): T[] {
  const chosen = (params.get(name) ?? "").toUpperCase().split(",");
  return all.filter((value) => chosen.includes(value));
}

export function readLook(search: string): ProjectLook {
  const params = new URLSearchParams(search);
  return {
    view: known(params, "view", VIEWS)[0] ?? "BOARD",
    filters: {
      text: params.get("q") ?? "",
      types: known(params, "type", TYPES),
      priorities: known(params, "priority", PRIORITIES),
      assignees: (params.get("assignee") ?? "").split(",").filter(Boolean),
    },
  };
}

/** "?view=list&type=bug", or "" for the board with everything on it. */
export function writeLook({ view, filters }: ProjectLook): string {
  const params = new URLSearchParams();
  const set = (name: string, value: string): void => {
    if (value) params.set(name, value);
  };
  if (view !== "BOARD") set("view", view.toLowerCase());
  set("q", filters.text.trim());
  set("type", filters.types.join(",").toLowerCase());
  set("priority", filters.priorities.join(",").toLowerCase());
  set("assignee", filters.assignees.join(","));

  // A comma is allowed in a query and easier to read than %2C.
  const query = params.toString().replaceAll("%2C", ",");
  return query && `?${query}`;
}
