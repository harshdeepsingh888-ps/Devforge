import type { Repository } from "../git.types.js";

export const MAX_LISTED_REPOSITORIES = 200;

export interface RepositoryRepository {
  /** Throws DuplicateRepositoryError when the workspace already has it. */
  create(repository: Repository): Promise<Repository>;
  findById(workspaceId: string, id: string): Promise<Repository | null>;
  /**
   * For a webhook delivery, which names a repository and no workspace. Only call
   * it once the delivery's signature is verified.
   */
  findByIdInAnyWorkspace(id: string): Promise<Repository | null>;
  /** Newest first, up to MAX_LISTED_REPOSITORIES. */
  findByWorkspace(workspaceId: string): Promise<Repository[]>;
  recordDelivery(id: string, at: Date): Promise<void>;
  /**
   * Removes a repository that has no commits. False when there was none to
   * remove: deleting commits would also delete their builds and deployments.
   */
  deleteWithoutCommits(workspaceId: string, id: string): Promise<boolean>;
}
