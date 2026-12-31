import type { PullRequest } from "../git.types.js";

export interface PullRequestRepository {
  /**
   * Stores it, or brings the stored one up to date, together with exactly these
   * items. False, and nothing changes, when a later report was stored already:
   * GitHub's deliveries can overtake each other.
   */
  save(pullRequest: PullRequest, workItemIds: string[]): Promise<boolean>;
  /** When each of these was changed last, as far as it is stored here. */
  findChangeTimes(repositoryId: string, numbers: number[]): Promise<Map<number, string>>;
  /** The `limit` that were opened last, newest first, and how many there are. */
  findByWorkItem(
    workspaceId: string,
    workItemId: string,
    limit: number,
  ): Promise<{ pullRequests: PullRequest[]; count: number }>;
}
