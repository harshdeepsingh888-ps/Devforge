import type { Repository } from "../git.types.js";

export interface RepositoryRepository {
  create(repository: Repository): Promise<Repository>;
  findById(workspaceId: string, id: string): Promise<Repository | null>;
  /**
   * For a webhook delivery, which names a repository and no workspace. Only call
   * it once the delivery's signature is verified.
   */
  findByIdInAnyWorkspace(id: string): Promise<Repository | null>;
  findByWorkspace(workspaceId: string): Promise<Repository[]>;
}
