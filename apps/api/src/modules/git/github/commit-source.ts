import type { PushedCommit, ReportedPullRequest } from "../git.types.js";

/** Where to ask for what a webhook did not report. */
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
  /** The hundred pull requests that changed last. Throws the same. */
  listPullRequests(externalId: string): Promise<ReportedPullRequest[]>;
}
