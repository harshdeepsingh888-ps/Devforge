import { WorkItemBlockerInvalidError } from "./work-management.errors.js";
import type { WorkItem, WorkflowState } from "./work-management.types.js";

/** One item that has to wait for another. */
export interface BlockerPair {
  workItemId: string;
  blockerId: string;
}

/** Enough for any real item, and few enough to read. */
export const MAX_BLOCKERS = 20;

/** Whether `waiting` has to wait for `other`, directly or through items between them. */
function waitsFor(pairs: readonly BlockerPair[], waiting: string, other: string): boolean {
  const seen = new Set<string>();
  const open = [waiting];
  for (let id = open.pop(); id !== undefined; id = open.pop()) {
    if (id === other) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    open.push(...pairs.filter((pair) => pair.workItemId === id).map(({ blockerId }) => blockerId));
  }
  return false;
}

/**
 * Whether the pair is new. Throws when it cannot be: two items that wait for each
 * other would both wait for ever. `pairs` are all of the project.
 */
export function isNewBlocker(
  pairs: readonly BlockerPair[],
  { workItemId, blockerId }: BlockerPair,
): boolean {
  if (workItemId === blockerId) {
    throw new WorkItemBlockerInvalidError("An item cannot be blocked by itself.");
  }
  const own = pairs.filter((pair) => pair.workItemId === workItemId);
  if (own.some((pair) => pair.blockerId === blockerId)) return false;
  if (waitsFor(pairs, blockerId, workItemId)) {
    throw new WorkItemBlockerInvalidError(
      "That item already waits for this one, directly or through others. Both would wait for ever.",
    );
  }
  if (own.length >= MAX_BLOCKERS) {
    throw new WorkItemBlockerInvalidError(`An item can be blocked by at most ${MAX_BLOCKERS} others.`);
  }
  return true;
}

const isOver = (item: WorkItem, states: ReadonlyMap<string, Pick<WorkflowState, "category">>) =>
  ["COMPLETED", "CANCELED"].includes(states.get(item.workflowStateId)?.category ?? "");

/**
 * What an item still waits for. Nothing once it is finished itself, and a blocker
 * that is done or canceled holds nobody up. One that is only an idea does.
 */
export function openBlockers(
  item: WorkItem,
  items: ReadonlyMap<string, WorkItem>,
  states: ReadonlyMap<string, Pick<WorkflowState, "category">>,
): WorkItem[] {
  if (isOver(item, states)) return [];
  return item.blockerIds
    .map((id) => items.get(id))
    .filter((blocker) => blocker !== undefined)
    .filter((blocker) => !isOver(blocker, states));
}
