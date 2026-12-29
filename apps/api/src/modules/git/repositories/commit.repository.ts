import type { Commit } from "../git.types.js";

export interface CommitRepository {
  create(commit: Commit): Promise<Commit>;
  /**
   * Stores those of one repository's commits that are not there yet, and returns
   * all of them as stored. Commits that exist are left as they are.
   */
  createMissing(repositoryId: string, commits: Commit[]): Promise<Commit[]>;
  findByExternalId(repositoryId: string, sha: string): Promise<Commit | null>;
  findById(workspaceId: string, id: string): Promise<Commit | null>;
  listByWorkspace(workspaceId: string): Promise<Commit[]>;
}
