/* What a person may do with a comment. No React. */

import type { Comment, WorkspaceRole } from "../types/api.types.ts";

/** The server's limit. */
/** Where one comment is on its item's page, as the end of an address. */
export const commentAnchor = (commentId: string): string => `#comment-${commentId}`;

export const COMMENT_MAX_LENGTH = 5_000;

/** The server decides; this only keeps buttons that would be refused away. */
export function commentRights(
  comment: Pick<Comment, "authorUserId">,
  userId: string | undefined,
  role: WorkspaceRole | undefined,
): { edit: boolean; remove: boolean } {
  const writes = role !== undefined && role !== "VIEWER";
  const isAuthor = userId !== undefined && comment.authorUserId === userId;
  return {
    edit: writes && isAuthor,
    remove: writes && (isAuthor || role === "ADMIN" || role === "OWNER"),
  };
}

/**
 * The comments once a person has posted one: it answers every open question but their
 * own. The server decides the same way.
 */
export const withPosted = (comments: readonly Comment[], posted: Comment): Comment[] => [
  ...comments.map((comment) =>
    comment.needsAnswer && (comment.byAssistant || comment.authorUserId !== posted.authorUserId)
      ? { ...comment, needsAnswer: false }
      : comment,
  ),
  posted,
];

/** The two times of an untouched comment can differ by a moment. */
export const isEdited = ({ createdAt, updatedAt }: Pick<Comment, "createdAt" | "updatedAt">): boolean =>
  updatedAt !== undefined && Date.parse(updatedAt) - Date.parse(createdAt) > 1000;
