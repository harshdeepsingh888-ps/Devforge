/*
 * Words for the comment and history lists on a work item. Pure, so every case
 * is testable under node --test; the inspector only renders what these return.
 *
 * Names come from the server (`author` on a comment, `actor` on a history
 * entry), so a person who has left the workspace is still named. Nothing here
 * ever shows a raw user id: when no name is known, the label says so.
 */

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

export interface HistoryEntryLike {
  action: string;
  actorUserId: string;
  fromStateId?: string | null;
  toStateId?: string | null;
  toAssigneeUserId?: string | null;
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

/** What happened, as a phrase that follows the person's name. */
export function describeHistoryAction(
  entry: HistoryEntryLike,
  context: HistoryContext,
): string {
  switch (entry.action) {
    case "CREATED":
      return "created this item";

    case "TRANSITIONED": {
      const from = stateName(entry.fromStateId, context.states);
      const to = stateName(entry.toStateId, context.states);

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

    case "UPDATED":
      return "updated the details";

    case "ARCHIVED":
      return "archived it";

    default:
      // An action this version does not know. Say something true and generic
      // rather than printing the server's raw value.
      return "made a change";
  }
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
 * out: the comment itself is in the list. Edits by one person in a row become
 * one line, the newest: the server does not record what each of them changed.
 */
export function mergeActivity<
  C extends { createdAt: string },
  H extends { createdAt: string; action: string; actorUserId: string },
>(
  comments: readonly C[],
  history: readonly H[],
): ({ kind: "comment"; comment: C } | { kind: "change"; change: H })[] {
  const timeOf = (entry: { createdAt: string }): number =>
    Date.parse(entry.createdAt) || 0;

  return [
    ...comments.map((comment) => ({
      at: timeOf(comment),
      entry: { kind: "comment" as const, comment },
    })),
    ...history
      .filter(({ action }) => action !== "COMMENTED")
      .map((change) => ({
        at: timeOf(change),
        entry: { kind: "change" as const, change },
      })),
  ]
    .sort((a, b) => b.at - a.at)
    .map(({ entry }) => entry)
    .filter((entry, index, all) => {
      const newer = all[index - 1];
      return !(
        entry.kind === "change" &&
        entry.change.action === "UPDATED" &&
        newer?.kind === "change" &&
        newer.change.action === "UPDATED" &&
        newer.change.actorUserId === entry.change.actorUserId
      );
    });
}
