import type { PushedCommit } from "../git.types.js";

/** Where commits can be asked for, besides being told about them by a webhook. */
export interface CommitSource {
  /**
   * One page of the commits on the default branch since a moment, newest first.
   * Throws RepositoryNotPublicError or GithubUnavailableError.
   */
  listCommits(
    externalId: string,
    since: Date,
    page: number,
  ): Promise<{ commits: PushedCommit[]; isLastPage: boolean }>;
}
