import type { Comment, CreateCommentInput } from "../work-management.types.js";

export interface CommentRepository {
  create(input: CreateCommentInput): Promise<Comment>;
  findById(workspaceId: string, commentId: string): Promise<Comment | null>;
  findByWorkItem(workspaceId: string, workItemId: string): Promise<Comment[]>;
  /** Questions without an answer on work that is not finished, the oldest first. */
  findOpenQuestions(workspaceId: string, limit: number): Promise<Comment[]>;
  /**
   * The questions on an item have their answer. Those `askedBy` this person stay open,
   * and so does the comment `except`. That is no edit, so `updatedAt` does not move.
   */
  settleQuestions(
    workspaceId: string,
    workItemId: string,
    unless: { except: string; askedBy: string | null },
  ): Promise<void>;
  /** The same for one of them. */
  settleQuestion(workspaceId: string, commentId: string): Promise<Comment | null>;
  update(workspaceId: string, commentId: string, content: string): Promise<Comment | null>;
  delete(workspaceId: string, commentId: string): Promise<boolean>;
}
