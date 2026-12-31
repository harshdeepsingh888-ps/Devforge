import type { WorkItem, WorkItemPriority, WorkItemType } from "./work-management.types.js";

/** What did it, when it was not the person themself at the screen. */
export type ChangedVia =
  | "assistant"
  /** What it calls itself, such as "Claude Code". */
  | { assistant: string }
  | { commit: { sha: string; by: string } };

/**
 * One field that changed, in the words of that day: a parent or a team may be
 * renamed or gone when somebody reads it.
 *
 * People are not here. Their ids have columns of their own, and names are looked
 * up when the history is read.
 */
export type FieldChange =
  | { field: "title"; from: string; to: string }
  | { field: "type"; from: WorkItemType; to: WorkItemType }
  | { field: "priority"; from: WorkItemPriority; to: WorkItemPriority }
  | { field: "storyPoints"; from: number | null; to: number | null }
  | { field: "dueDate"; from: string | null; to: string | null }
  | { field: "team" | "parent"; from: string | null; to: string | null }
  /** One item it waits for, now (`to`) or no longer (`from`). */
  | { field: "blockedBy"; from: string | null; to: string | null }
  /** Both with the key it had there, such as "Shop (SHO-4)". */
  | { field: "project"; from: string; to: string }
  | { field: "assignee" }
  | { field: "idea"; to: boolean }
  /** Chosen to be done next, or not any more. */
  | { field: "next"; to: boolean }
  /** Work that was written down after it was begun or finished. Only on CREATED. */
  | { field: "state"; to: string }
  /**
   * Only the text that was replaced, which is stored nowhere else. The newer one
   * is in the item or in the next entry; keeping both would store all texts twice.
   */
  | { field: "description"; from: string | null; isEmptyNow: boolean };

/** What goes into the history entry's metadata, or null when there is nothing to say. */
export function historyDetails(
  via: ChangedVia | undefined,
  changes: readonly FieldChange[] = [],
): string | null {
  if (!via && changes.length === 0) return null;
  return JSON.stringify({
    ...(changes.length > 0 && { changes }),
    ...(typeof via === "object"
      ? { via: "commit" in via ? "commit" : "assistant", ...via }
      : via && { via }),
  });
}

export interface HistoryDetails {
  changes: FieldChange[];
  isByAssistant: boolean;
  assistantName: string | null;
  commit: { sha: string; by: string } | null;
}

/** What historyDetails wrote. Older entries say nothing. */
export function readHistoryDetails(metadataJson: string | null): HistoryDetails {
  try {
    const details = JSON.parse(metadataJson ?? "null") as {
      changes?: FieldChange[];
      via?: string;
      assistant?: string;
      commit?: { sha: string; by: string };
    } | null;
    return {
      changes: Array.isArray(details?.changes) ? details.changes : [],
      isByAssistant: details?.via === "assistant",
      assistantName: details?.assistant ?? null,
      commit: details?.via === "commit" ? (details.commit ?? null) : null,
    };
  } catch {
    return { changes: [], isByAssistant: false, assistantName: null, commit: null };
  }
}

/** The fields that really differ, out of those someone sent. */
export function changedFields(
  existing: WorkItem,
  updates: Partial<WorkItem>,
): Partial<WorkItem> {
  const isChanged = ([field, value]: [string, unknown]): boolean =>
    field === "description"
      ? (value ?? "") !== (existing.description ?? "")
      : value !== existing[field as keyof WorkItem];

  return Object.fromEntries(Object.entries(updates).filter(isChanged));
}

/** Tells the changes apart. `nameOf...` turn the ids of today into words. */
export async function describeChanges(
  existing: WorkItem,
  updates: Partial<WorkItem>,
  names: {
    ofTeam: (id: string) => Promise<string | null>;
    ofItem: (id: string) => Promise<string | null>;
  },
): Promise<FieldChange[]> {
  const changes: FieldChange[] = [];
  if (updates.ideaSince !== undefined) {
    changes.push({ field: "idea", to: updates.ideaSince !== null });
  }
  // An idea cannot be next, so that much goes without saying.
  if (updates.nextSince !== undefined && !updates.ideaSince) {
    changes.push({ field: "next", to: updates.nextSince !== null });
  }
  const word = async (
    id: string | null,
    nameOf: (id: string) => Promise<string | null>,
  ) => (id ? await nameOf(id) : null);

  if (updates.title !== undefined) {
    changes.push({ field: "title", from: existing.title, to: updates.title });
  }
  if (updates.description !== undefined) {
    changes.push({
      field: "description",
      from: existing.description || null,
      isEmptyNow: !updates.description,
    });
  }
  if (updates.type !== undefined) {
    changes.push({ field: "type", from: existing.type, to: updates.type });
  }
  if (updates.priority !== undefined) {
    changes.push({ field: "priority", from: existing.priority, to: updates.priority });
  }
  if (updates.storyPoints !== undefined) {
    changes.push({ field: "storyPoints", from: existing.storyPoints, to: updates.storyPoints });
  }
  if (updates.dueDate !== undefined) {
    changes.push({ field: "dueDate", from: existing.dueDate, to: updates.dueDate });
  }
  if (updates.assigneeUserId !== undefined) changes.push({ field: "assignee" });
  if (updates.teamId !== undefined) {
    changes.push({
      field: "team",
      from: await word(existing.teamId, names.ofTeam),
      to: await word(updates.teamId, names.ofTeam),
    });
  }
  if (updates.parentId !== undefined) {
    changes.push({
      field: "parent",
      from: await word(existing.parentId, names.ofItem),
      to: await word(updates.parentId, names.ofItem),
    });
  }
  return changes;
}
