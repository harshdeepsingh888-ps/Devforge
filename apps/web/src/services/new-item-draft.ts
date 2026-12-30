/* The text of an item somebody began to write and left. No React. */

import type { Workspace } from "../types/api.types.ts";

export interface ItemDraft {
  title: string;
  description: string;
}

export const newItemDraftKey = (workspace: Workspace, projectId: string): string =>
  `devforge_new_item_${workspace.membership?.userId}_${workspace.id}_${projectId}`;

/** Null when there is nothing worth keeping. */
export const writeItemDraft = (draft: ItemDraft): string | null =>
  draft.title.trim() || draft.description.trim() ? JSON.stringify(draft) : null;

export function readItemDraft(stored: string | null): ItemDraft | null {
  try {
    const { title, description } = JSON.parse(stored ?? "null") as Partial<ItemDraft>;
    return typeof title === "string" && typeof description === "string"
      ? { title, description }
      : null;
  } catch {
    // Nothing stored, or not something this version wrote.
    return null;
  }
}
