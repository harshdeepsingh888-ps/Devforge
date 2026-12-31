/* A new item somebody began to write, and the project it goes to. No React. */

import type { Project, Workspace } from "../types/api.types.ts";

export interface ItemDraft {
  title: string;
  description: string;
  /** Where it was meant to go. */
  projectId: string | null;
}

/**
 * One for the workspace, because the form opens on every screen of it. A form for a child
 * of an item cannot change its project, so it has its own.
 */
export const newItemDraftKey = (workspace: Workspace, parentProjectId?: string): string =>
  [
    "devforge_new_item",
    workspace.membership?.userId,
    workspace.id,
    ...(parentProjectId ? [parentProjectId] : []),
  ].join("_");

/** Null when there is nothing worth keeping. */
export const writeItemDraft = (draft: ItemDraft): string | null =>
  draft.title.trim() || draft.description.trim() ? JSON.stringify(draft) : null;

export function readItemDraft(stored: string | null): ItemDraft | null {
  try {
    const { title, description, projectId } = JSON.parse(stored ?? "null") as Partial<ItemDraft>;
    return typeof title === "string" && typeof description === "string"
      ? { title, description, projectId: typeof projectId === "string" ? projectId : null }
      : null;
  } catch {
    // Nothing stored, or not something this version wrote.
    return null;
  }
}

/** An archived project takes nothing new. */
export const projectsForItems = (projects: readonly Project[]): Project[] =>
  projects.filter(({ status }) => status !== "ARCHIVED");

/** The first of the wished projects that is still there, or else any. */
export const projectToStartIn = (
  projects: readonly Project[],
  wishes: readonly (string | null | undefined)[],
): string => {
  const wished = wishes.find((id) => projects.some((project) => project.id === id));
  return wished ?? projects[0]?.id ?? "";
};

const lastProjectKey = (workspace: Workspace): string => `devforge_last_project_${workspace.id}`;

/** The project somebody opened or wrote to last in this browser. */
export const lastProjectId = (workspace: Workspace): string | null => {
  try {
    return localStorage.getItem(lastProjectKey(workspace));
  } catch {
    return null;
  }
};

export const rememberProject = (workspace: Workspace, projectId: string): void => {
  try {
    localStorage.setItem(lastProjectKey(workspace), projectId);
  } catch {
    // Without storage the form starts with the first project.
  }
};
