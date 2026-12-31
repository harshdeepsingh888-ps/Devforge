/*
 * What the board and the list show, and in what order. Pure, so it is testable
 * under node --test like the other service modules.
 */

import type {
  WorkItem,
  WorkItemPriority,
  WorkItemType,
  WorkflowDetails,
  WorkflowState,
} from "../types/api.types";

/**
 * How far along a state is, in the app's own terms: metal is cold until
 * someone works it, hot while they do, and cools when it is finished.
 */
export type Heat = "cold" | "hot" | "cool" | "dropped";

export function heatOf(
  state: Pick<WorkflowState, "category" | "isInitial" | "isTerminal">,
): Heat {
  switch (state.category) {
    case "COMPLETED":
      return "cool";
    case "CANCELED":
      return "dropped";
    case "STARTED":
      return "hot";
    case "BACKLOG":
    case "UNSTARTED":
      return "cold";
    default:
      // A workflow made without categories still says where it starts and ends.
      return state.isTerminal ? "cool" : state.isInitial ? "cold" : "hot";
  }
}

/**
 * The state after which "In Review" can be added: the only one in which work is going on.
 * Null where there is a second one already.
 */
export function stateBeforeReview(states: readonly WorkflowState[]): WorkflowState | null {
  const hot = states.filter((state) => heatOf(state) === "hot");
  return hot.length === 1 ? hot[0]! : null;
}

/** How full a hot state's mark is: later states are further along. Between 0 and 1. */
export function heatLevel(
  state: WorkflowState,
  states: readonly WorkflowState[],
): number {
  const heat = heatOf(state);

  if (heat !== "hot") {
    return heat === "cool" ? 1 : 0;
  }

  const hot = states.filter((candidate) => heatOf(candidate) === "hot");
  const index = hot.findIndex((candidate) => candidate.id === state.id);

  return (Math.max(index, 0) + 1) / (hot.length + 1);
}

/** The states an item may move to next, in the workflow's order. */
export function nextStates(
  item: Pick<WorkItem, "workflowStateId">,
  workflow: WorkflowDetails | null,
): WorkflowState[] {
  if (!workflow || !item.workflowStateId) {
    return [];
  }

  const targets = new Set(
    workflow.transitions
      .filter((transition) => transition.fromStateId === item.workflowStateId)
      .map((transition) => transition.toStateId),
  );

  // Not doing something is no step on the way. It has its own question, with a reason.
  return workflow.states.filter((state) => targets.has(state.id) && heatOf(state) !== "dropped");
}

/** Work that is still to be done, and ideas: what somebody can decide against. */
export const canDrop = (item: WorkItem, states: readonly WorkflowState[]): boolean =>
  states.some(
    (state) => state.id === item.workflowStateId && ["cold", "hot"].includes(heatOf(state)),
  );

/** An idea is written down, but nobody decided to do it: it is not on the board. */
export const isIdea = ({ ideaSince }: Pick<WorkItem, "ideaSince">): boolean =>
  Boolean(ideaSince);

export const byNewestIdea = (ideas: readonly WorkItem[]): WorkItem[] =>
  [...ideas].sort((a, b) => (b.ideaSince ?? "").localeCompare(a.ideaSince ?? ""));

/** Stands for "nobody" in a list of people to filter by. */
export const UNASSIGNED = "unassigned";

export interface ItemFilters {
  text: string;
  types: readonly WorkItemType[];
  priorities: readonly WorkItemPriority[];
  /** User ids, or UNASSIGNED. */
  assignees: readonly string[];
}

export const NO_FILTERS: ItemFilters = {
  text: "",
  types: [],
  priorities: [],
  assignees: [],
};

export const isFiltering = (filters: ItemFilters): boolean =>
  filters.text.trim() !== "" ||
  filters.types.length > 0 ||
  filters.priorities.length > 0 ||
  filters.assignees.length > 0;

/**
 * Within one filter any choice matches; across filters all must. Every word of
 * the text must appear somewhere in the item's key, title, description or the
 * title of what it belongs to, in any order.
 */
export function filterItems(
  items: readonly WorkItem[],
  filters: ItemFilters,
): WorkItem[] {
  const words = filters.text.toLowerCase().split(/\s+/).filter(Boolean);
  const titles = new Map(items.map((item) => [item.id, item.title]));

  const allows = <T>(chosen: readonly T[], value: T): boolean =>
    chosen.length === 0 || chosen.includes(value);

  return items.filter((item) => {
    if (
      !allows(filters.types, item.type ?? "TASK") ||
      !allows(filters.priorities, item.priority ?? "MEDIUM") ||
      !allows(filters.assignees, item.assigneeUserId ?? UNASSIGNED)
    ) {
      return false;
    }

    const parent = item.parentId ? titles.get(item.parentId) : "";
    const haystack =
      `${item.key ?? ""} ${item.title} ${item.description ?? ""} ${parent ?? ""}`.toLowerCase();

    return words.every((word) => haystack.includes(word));
  });
}

const PRIORITY_ORDER: Record<WorkItemPriority, number> = {
  URGENT: 0,
  HIGH: 1,
  MEDIUM: 2,
  LOW: 3,
};

/**
 * The keys of what an item still waits for. Nothing once it is finished itself, and a blocker that
 * is done or canceled holds nobody up. The server's answers say the same.
 */
export function blockedBy(
  item: Pick<WorkItem, "blockerIds" | "workflowStateId">,
  allItems: readonly WorkItem[],
  states: readonly WorkflowState[],
): string[] {
  if (!item.blockerIds?.length) return [];
  const over = new Set(
    states.filter((state) => ["cool", "dropped"].includes(heatOf(state))).map(({ id }) => id),
  );
  const isOver = ({ workflowStateId }: Pick<WorkItem, "workflowStateId">): boolean =>
    over.has(workflowStateId ?? "");
  if (isOver(item)) return [];
  return item.blockerIds
    .map((id) => allItems.find((candidate) => candidate.id === id))
    .filter((blocker) => blocker !== undefined)
    .filter((blocker) => !isOver(blocker))
    .map(({ key, title }) => key ?? title);
}

/** Most urgent first. Of those equally urgent what is due first, then the newest. */
export function sortByUrgency(items: readonly WorkItem[]): WorkItem[] {
  return [...items].sort(
    (a, b) =>
      // What somebody chose to be done next, the last choice on top.
      (b.nextSince ?? "").localeCompare(a.nextSince ?? "") ||
      PRIORITY_ORDER[a.priority ?? "MEDIUM"] -
        PRIORITY_ORDER[b.priority ?? "MEDIUM"] ||
      // Written this way, days sort like text. Without one it can wait.
      (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999") ||
      (b.createdAt ?? "").localeCompare(a.createdAt ?? ""),
  );
}

/**
 * How many items are finished. Canceled ones count on neither side. An item with
 * others below it only groups them, so it is not counted itself, and neither is an
 * idea; the server's
 * answer about where a project stands counts the same way.
 */
export function progressOf(
  items: readonly WorkItem[],
  states: readonly WorkflowState[],
): Record<Heat, number> & { total: number } {
  const heats = new Map(states.map((state) => [state.id, heatOf(state)]));
  const counts = { cold: 0, hot: 0, cool: 0, dropped: 0 };

  const work = items.filter((item) => !isIdea(item));
  const groups = new Set(work.map(({ parentId }) => parentId));

  for (const item of work) {
    if (groups.has(item.id)) continue;
    counts[heats.get(item.workflowStateId ?? "") ?? "cold"] += 1;
  }

  return { ...counts, total: counts.cold + counts.hot + counts.cool };
}

/**
 * The epics and features that are still open although the work in them is over. Whether
 * more has to come is for people to say, so nothing moves by itself.
 */
export function finishedInside(
  items: readonly WorkItem[],
  states: readonly WorkflowState[],
): ReadonlySet<string> {
  const heats = new Map(states.map((state) => [state.id, heatOf(state)]));
  const heatOfItem = (item: WorkItem): Heat => heats.get(item.workflowStateId ?? "") ?? "cold";
  const isOver = (item: WorkItem): boolean => ["cool", "dropped"].includes(heatOfItem(item));

  const inside = new Map<string, WorkItem[]>();
  for (const item of items) {
    if (!item.parentId || isIdea(item)) continue;
    inside.set(item.parentId, [...(inside.get(item.parentId) ?? []), item]);
  }
  return new Set(
    items
      .filter((item) => {
        const work = inside.get(item.id) ?? [];
        return (
          !isIdea(item) &&
          !isOver(item) &&
          work.every(isOver) &&
          work.some((child) => heatOfItem(child) === "cool")
        );
      })
      .map(({ id }) => id),
  );
}

/** Adds the value if it is missing, removes it if it is there. */
export const toggled = <T>(values: readonly T[], value: T): T[] =>
  values.includes(value)
    ? values.filter((candidate) => candidate !== value)
    : [...values, value];

const TYPES: readonly WorkItemType[] = ["TASK", "BUG", "FEATURE", "EPIC"];

/** What an item can be with what is in it now. The server checks the same. */
export function typesFor(item: WorkItem, all: readonly WorkItem[]): readonly WorkItemType[] {
  const inside = all.filter(({ parentId }) => parentId === item.id);
  return TYPES.filter((type) =>
    inside.every((child) => parentTypesFor(child.type ?? "TASK").includes(type)),
  );
}

/** What may be the parent of an item of this type. An epic has none. */
export function parentTypesFor(type: WorkItemType): readonly WorkItemType[] {
  switch (type) {
    case "EPIC":
      return [];
    case "FEATURE":
      return ["EPIC"];
    default:
      return ["EPIC", "FEATURE"];
  }
}
