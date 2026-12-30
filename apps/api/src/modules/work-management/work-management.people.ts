import type { UserRepository } from "../auth/repositories/user.repository.js";

/**
 * The only facts about a person that comments and history show to other
 * members of a workspace: who they are, by id and display name. Never the
 * email, the password hash or anything else on the user record.
 */
export interface PersonSummary {
  id: string;
  displayName: string;
}

/**
 * Looks up each distinct user id once. An id that no longer resolves to a
 * user is simply absent from the result.
 */
export async function resolvePeople(
  userRepository: Pick<UserRepository, "findById">,
  userIds: readonly string[],
): Promise<Map<string, PersonSummary>> {
  const people = new Map<string, PersonSummary>();

  await Promise.all(
    [...new Set(userIds)].map(async (userId) => {
      const user = await userRepository.findById(userId);

      if (user) {
        people.set(userId, { id: user.id, displayName: user.displayName });
      }
    }),
  );

  return people;
}

/** Adds `author` to each comment; null when the user can no longer be found. */
export async function withAuthors<T extends { authorUserId: string }>(
  userRepository: Pick<UserRepository, "findById">,
  comments: readonly T[],
): Promise<Array<T & { author: PersonSummary | null }>> {
  const people = await resolvePeople(
    userRepository,
    comments.map((comment) => comment.authorUserId),
  );

  return comments.map((comment) => ({
    ...comment,
    author: people.get(comment.authorUserId) ?? null,
  }));
}

/**
 * Adds who did it and whom it was assigned to; null when the user can no longer
 * be found, or when the entry is not about an assignment.
 */
export async function withPeople<
  T extends {
    actorUserId: string;
    fromAssigneeUserId: string | null;
    toAssigneeUserId: string | null;
  },
>(
  userRepository: Pick<UserRepository, "findById">,
  entries: readonly T[],
): Promise<
  Array<
    T & {
      actor: PersonSummary | null;
      fromAssignee: PersonSummary | null;
      toAssignee: PersonSummary | null;
    }
  >
> {
  const people = await resolvePeople(
    userRepository,
    entries
      .flatMap((entry) => [
        entry.actorUserId,
        entry.fromAssigneeUserId,
        entry.toAssigneeUserId,
      ])
      .filter((id) => id !== null),
  );
  const find = (id: string | null) => (id ? (people.get(id) ?? null) : null);

  return entries.map((entry) => ({
    ...entry,
    actor: find(entry.actorUserId),
    fromAssignee: find(entry.fromAssigneeUserId),
    toAssignee: find(entry.toAssigneeUserId),
  }));
}
