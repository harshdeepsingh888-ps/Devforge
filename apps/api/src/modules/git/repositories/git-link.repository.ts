import type { CommitAdrLink, CommitWorkItemLink } from "../git.types.js";

export interface GitLinkRepository {
  linkCommitToWorkItem(
    commitId: string,
    workItemId: string,
    workspaceId: string,
  ): Promise<CommitWorkItemLink>;
  /** Links that exist already are skipped. Returns how many were new. */
  linkCommitsToWorkItems(links: CommitWorkItemLink[]): Promise<number>;
  /**
   * True for whoever asks first about this commit and item, and never again, also
   * when two ask at the same moment.
   */
  claimClose(commitId: string, workItemId: string): Promise<boolean>;
  linkCommitToAdr(
    commitId: string,
    adrId: string,
    workspaceId: string,
  ): Promise<CommitAdrLink>;
  getWorkItemsForCommit(
    commitId: string,
    workspaceId: string,
  ): Promise<CommitWorkItemLink[]>;
  getCommitsForWorkItem(
    workItemId: string,
    workspaceId: string,
  ): Promise<CommitWorkItemLink[]>;
  getAdrsForCommit(
    commitId: string,
    workspaceId: string,
  ): Promise<CommitAdrLink[]>;
}
