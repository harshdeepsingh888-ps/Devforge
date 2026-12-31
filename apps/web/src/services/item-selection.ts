/*
 * Which items of a list are ticked, and what is said after changing them.
 */

import type { WorkItem } from "../types/api.types.ts";

/**
 * The ticked ids after a click on one. With Shift everything from the last click to
 * this one follows it, in the order in which the list shows them.
 */
export function afterTick(
  ticked: ReadonlySet<string>,
  order: readonly string[],
  id: string,
  lastId: string | null,
  isRange: boolean,
): Set<string> {
  const next = new Set(ticked);
  const from = isRange && lastId !== null ? order.indexOf(lastId) : -1;
  const to = order.indexOf(id);
  const touched = from < 0 ? [id] : order.slice(Math.min(from, to), Math.max(from, to) + 1);
  for (const each of touched) {
    if (ticked.has(id)) next.delete(each);
    else next.add(each);
  }
  return next;
}

export const itemCount = (count: number): string => (count === 1 ? "1 item" : `${count} items`);

/** What was done, for example "8 items changed. 2 were like that already." */
export function changedLabel(changed: number, unchanged: number): string {
  if (changed === 0) return unchanged > 0 ? "Nothing to change." : "Nothing was changed.";
  const rest = unchanged > 0 ? ` ${unchanged} ${unchanged === 1 ? "was" : "were"} like that already.` : "";
  return `${itemCount(changed)} changed.${rest}`;
}

const REASONS_SHOWN = 3;

/** Who has each of these on this screen, for the server to compare with who has it now. */
export const assigneesOf = (
  items: readonly Pick<WorkItem, "id" | "assigneeUserId">[],
  ids: readonly string[],
): Record<string, string | null> =>
  Object.fromEntries(
    items
      .filter(({ id }) => ids.includes(id))
      .map(({ id, assigneeUserId }) => [id, assigneeUserId ?? null]),
  );

/** Why some were left as they are, or null when none was. */
export function refusedLabel(reasons: readonly string[]): string | null {
  if (reasons.length === 0) return null;
  const more = reasons.length - REASONS_SHOWN;
  const shown = reasons.slice(0, REASONS_SHOWN).join(" ");
  return `${itemCount(reasons.length)} not changed. ${shown}${more > 0 ? ` And ${more} more.` : ""}`;
}
