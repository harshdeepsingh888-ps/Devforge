/*
 * Words for the comment and history lists on a work item. Pure, so every case
 * is testable under node --test; the inspector only renders what these return.
 *
 * Names come from the server (`author` on a comment, `actor` on a history
 * entry), so a person who has left the workspace is still named. Nothing here
 * ever shows a raw user id: when no name is known, the label says so.
 */

import { formatDay } from "./due-date.ts";
import { isOnlyTicks } from "./formatted-text.ts";
import { priorityLabel, typeLabel } from "./labels.ts";

export interface PersonRef {
  id: string;
  displayName: string;
}

export const UNKNOWN_PERSON = "Unknown user";

/**
 * Who did it. The viewer's own comments and actions read "You". A missing or
 * blank name falls back to a plain label, never to the id.
 */
export function personLabel(input: {
  person: PersonRef | null | undefined;
  /** The id on the record itself; still known when the person could not be found. */
  userId: string;
  currentUserId: string | null | undefined;
}): string {
  const { person, userId, currentUserId } = input;

  if (currentUserId && userId === currentUserId) {
    return "You";
  }

  const name = person?.displayName?.trim();

  return name ? name : UNKNOWN_PERSON;
}

/** " through Claude Code", or nothing when the person did it at the screen. */
export const throughAssistant = (mark: {
  byAssistant?: boolean;
  isByAssistant?: boolean;
  assistantName?: string | null;
}): string =>
  mark.byAssistant || mark.isByAssistant ? ` through ${mark.assistantName || "an assistant"}` : "";

export interface HistoryEntryLike {
  action: string;
  actorUserId: string;
  fromStateId?: string | null;
  toStateId?: string | null;
  /** The names of the states, where the server sent them. */
  fromState?: string | null;
  toState?: string | null;
  fromAssigneeUserId?: string | null;
  toAssigneeUserId?: string | null;
  fromAssignee?: PersonRef | null;
  toAssignee?: PersonRef | null;
  metadataJson?: string | null;
}

interface Change {
  field: string;
  from?: unknown;
  to?: unknown;
  isEmptyNow?: unknown;
}

/** What an entry says about its change. Older entries say nothing. */
export function readDetails({ metadataJson }: { metadataJson?: string | null }): {
  changes: Change[];
  isByAssistant: boolean;
  assistantName: string | null;
  /** The commit that did it, where commits move their items. */
  commit: { sha: string; by: string } | null;
} {
  try {
    const details = JSON.parse(metadataJson ?? "{}") as {
      changes?: unknown;
      via?: unknown;
      assistant?: unknown;
      commit?: { sha?: unknown; by?: unknown } | null;
    } | null;
    const { sha, by } = details?.commit ?? {};
    const changes = Array.isArray(details?.changes) ? (details.changes as unknown[]) : [];
    return {
      changes: changes.filter(
        (change): change is Change =>
          typeof (change as Change | null)?.field === "string",
      ),
      isByAssistant: details?.via === "assistant",
      assistantName: typeof details?.assistant === "string" ? details.assistant : null,
      commit:
        details?.via === "commit" && typeof sha === "string"
          ? { sha, by: typeof by === "string" ? by : "" }
          : null,
    };
  } catch {
    return { changes: [], isByAssistant: false, assistantName: null, commit: null };
  }
}

/**
 * What did it, when that was a commit: "Commit 1a2b3c4 by Lee". The entry's person
 * only allowed commits to do so, and naming them would be misleading.
 */
export function commitLabel(entry: { metadataJson?: string | null }): string | null {
  const { commit } = readDetails(entry);
  return commit && `Commit ${commit.sha.slice(0, 7)}${commit.by ? ` by ${commit.by}` : ""}`;
}

/** " as Done" for work that was written down when it was begun or finished already. */
function asState(entry: { metadataJson?: string | null }): string {
  const to = readDetails(entry).changes.find(({ field }) => field === "state")?.to;
  return isWord(to) ? ` as ${to}` : "";
}

/** The description this change replaced, or null when there was none. */
export function replacedDescription(entry: { metadataJson?: string | null }): string | null {
  const from = readDetails(entry).changes.find(({ field }) => field === "description")?.from;
  return typeof from === "string" && from.trim() ? from : null;
}

export interface HistoryContext {
  currentUserId: string | null | undefined;
  /** Workflow states of the item, to turn state ids into names. */
  states: ReadonlyArray<{ id: string; name: string }>;
  /** Workspace members, to turn an assignee id into a name. */
  members: ReadonlyArray<{
    userId: string;
    user?: { displayName?: string | null } | null;
  }>;
}

function stateName(
  stateId: string | null | undefined,
  states: HistoryContext["states"],
): string | null {
  if (!stateId) {
    return null;
  }

  return states.find((state) => state.id === stateId)?.name ?? null;
}

const isWord = (value: unknown): value is string | number =>
  typeof value === "number" || (typeof value === "string" && value !== "");

/** Someone's name after a verb, where the one who acts is "yourself". */
function nameOf(
  person: PersonRef | null | undefined,
  id: string | null | undefined,
  actorUserId: string,
  { currentUserId, members }: HistoryContext,
): string | null {
  if (!id) return null;
  if (id === currentUserId) return id === actorUserId ? "yourself" : "you";
  if (id === actorUserId) return "themselves";
  return (
    person?.displayName?.trim() ||
    members.find(({ userId }) => userId === id)?.user?.displayName?.trim() ||
    "someone"
  );
}

/** One changed field in words, or null for one this version does not know. */
function describeChange(
  { field, from, to, isEmptyNow }: Change,
  entry: HistoryEntryLike,
  context: HistoryContext,
): string | null {
  switch (field) {
    case "title":
      return isWord(from) && isWord(to) ? `renamed it from “${from}” to “${to}”` : "renamed it";

    case "description":
      if (isEmptyNow) return "removed the description";
      return isWord(from) ? "changed the description" : "wrote the description";

    case "type":
      return isWord(from) && isWord(to)
        ? `changed the type from ${typeLabel(String(from))} to ${typeLabel(String(to))}`
        : "changed the type";

    case "priority":
      return isWord(from) && isWord(to)
        ? `changed the priority from ${priorityLabel(String(from))} to ${priorityLabel(String(to))}`
        : "changed the priority";

    case "storyPoints":
      if (!isWord(to)) return isWord(from) ? `removed the points (${from})` : "changed the points";
      return isWord(from) ? `changed the points from ${from} to ${to}` : `set the points to ${to}`;

    case "blockedBy":
      if (isWord(to)) return `marked it as blocked by ${to}`;
      return isWord(from) ? `took ${from} off as a blocker` : "changed what blocks it";

    case "project":
      return isWord(from) && isWord(to)
        ? `moved it from ${from} to ${to}`
        : "moved it to another project";

    case "dueDate": {
      const [before, after] = [from, to].map((day) => (typeof day === "string" ? formatDay(day) : ""));
      if (!after) return `removed the due date${before && ` (${before})`}`;
      return before
        ? `changed the due date from ${before} to ${after}`
        : `set the due date to ${after}`;
    }

    case "assignee": {
      const before = nameOf(entry.fromAssignee, entry.fromAssigneeUserId, entry.actorUserId, context);
      const after = nameOf(entry.toAssignee, entry.toAssigneeUserId, entry.actorUserId, context);
      if (after) return `assigned it to ${after}${before ? `, not ${before} any more` : ""}`;
      return before ? `removed ${before} as the assignee` : "changed the assignee";
    }

    case "idea":
      return to ? "put it with the ideas" : "made it real work";

    case "next":
      return to ? "chose it to be done next" : "took it off what comes next";

    case "team":
      if (isWord(to)) return `gave it to the team ${to}`;
      return isWord(from) ? `took it off the team ${from}` : "changed the team";

    case "parent":
      if (isWord(to)) return `moved it under ${to}`;
      return isWord(from) ? `took it out of ${from}` : "changed what it belongs to";

    default:
      return null;
  }
}

const listed = (phrases: readonly string[]): string =>
  phrases.length > 1
    ? `${phrases.slice(0, -1).join(", ")} and ${phrases.at(-1)}`
    : (phrases[0] ?? "");

/** What happened, as a phrase that follows the person's name. */
export function describeHistoryAction(
  entry: HistoryEntryLike,
  context: HistoryContext,
): string {
  switch (entry.action) {
    case "CREATED":
      return readDetails(entry).changes.some(({ field }) => field === "idea")
        ? "wrote this down as an idea"
        : `created this item${asState(entry)}`;

    case "TRANSITIONED": {
      const from = entry.fromState ?? stateName(entry.fromStateId, context.states);
      const to = entry.toState ?? stateName(entry.toStateId, context.states);

      if (from && to) {
        return `moved it from ${from} to ${to}`;
      }

      if (to) {
        return `moved it to ${to}`;
      }

      return "changed its status";
    }

    case "ASSIGNED": {
      const assignee = entry.toAssigneeUserId
        ? context.members
            .find((member) => member.userId === entry.toAssigneeUserId)
            ?.user?.displayName?.trim()
        : null;

      if (entry.toAssigneeUserId && assignee) {
        return `assigned it to ${assignee}`;
      }

      return "changed the assignee";
    }

    case "COMMENTED":
      return "commented";

    case "UPDATED": {
      const known = readDetails(entry)
        .changes.map((change) => describeChange(change, entry, context))
        .filter((phrase) => phrase !== null);
      return listed(known) || "updated the details";
    }

    case "ARCHIVED":
      return "archived it";

    default:
      // An action this version does not know. Say something true and generic
      // rather than printing the server's raw value.
      return "made a change";
  }
}

/** A whole sentence for a list about many items: "Ada moved it from Backlog to Done". */
export function describeChangeOf(
  entry: HistoryEntryLike & { actor?: PersonRef | null },
  itemCount = 1,
): string {
  const who =
    commitLabel(entry) ??
    personLabel({ person: entry.actor, userId: entry.actorUserId, currentUserId: null });
  const what =
    itemCount > 1
      ? readDetails(entry).changes.some(({ field }) => field === "idea")
        ? `wrote down ${itemCount} ideas`
        : `created ${itemCount} items${asState(entry)}`
      : describeHistoryAction(entry, { currentUserId: null, states: [], members: [] });
  return `${who} ${what}${throughAssistant(readDetails(entry))}`;
}

/** A short local date and time, or "" when the timestamp is not a date. */
export function formatWhen(iso: string | null | undefined): string {
  if (!iso) {
    return "";
  }

  const date = new Date(iso);

  if (Number.isNaN(date.getTime())) {
    return "";
  }

  return date.toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * Comments and changes as one list, newest first. A "commented" entry is left
 * out: the comment itself is in the list. Older edits do not say what they
 * changed, so those by one person in a row become one line, the newest. So do
 * the boxes somebody ticked one after the other.
 */
export function mergeActivity<
  C extends { createdAt: string },
  H extends {
    createdAt: string;
    action: string;
    actorUserId: string;
    metadataJson?: string | null;
  },
>(
  comments: readonly C[],
  history: readonly H[],
  /** As it is now. What a change made of it is only known from the change after. */
  description?: string | null,
): ({ kind: "comment"; comment: C } | { kind: "change"; change: H; isTicking: boolean })[] {
  const timeOf = (entry: { createdAt: string }): number =>
    Date.parse(entry.createdAt) || 0;
  const ticking = new Set<H>();
  let after = description ?? "";
  for (const change of [...history].sort((a, b) => timeOf(b) - timeOf(a))) {
    const { changes } = readDetails(change);
    const edit = changes.find(({ field }) => field === "description");
    if (!edit) continue;
    const before = typeof edit.from === "string" ? edit.from : "";
    if (changes.length === 1 && isOnlyTicks(before, after)) ticking.add(change);
    after = before;
  }
  const isBareEdit = (change: H): boolean =>
    change.action === "UPDATED" && readDetails(change).changes.length === 0;

  return [
    ...comments.map((comment) => ({
      at: timeOf(comment),
      entry: { kind: "comment" as const, comment },
    })),
    ...history
      .filter(({ action }) => action !== "COMMENTED")
      .map((change) => ({
        at: timeOf(change),
        entry: { kind: "change" as const, change, isTicking: ticking.has(change) },
      })),
  ]
    .sort((a, b) => b.at - a.at)
    .map(({ entry }) => entry)
    .filter((entry, index, all) => {
      const newer = all[index - 1];
      return !(
        entry.kind === "change" &&
        newer?.kind === "change" &&
        newer.change.actorUserId === entry.change.actorUserId &&
        ((isBareEdit(entry.change) && isBareEdit(newer.change)) ||
          (entry.isTicking &&
            newer.isTicking &&
            throughAssistant(readDetails(entry.change)) ===
              throughAssistant(readDetails(newer.change))))
      );
    });
}
