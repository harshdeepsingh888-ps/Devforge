export const GIT_PROVIDERS = ["GITHUB"] as const;
export type GitProvider = (typeof GIT_PROVIDERS)[number];

export interface Repository {
  id: string;
  workspaceId: string;
  name: string;
  provider: GitProvider;
  externalId: string; // Repo ID from provider
  url: string;
  /** The project whose work is done in it; null until somebody chooses one. */
  projectId: string | null;
  /** When GitHub last reached this repository's webhook; null until it does. */
  lastDeliveryAt: string | null;
  /** Since when its commits move the items they name; null when they do not. */
  movesItemsSince: string | null;
  /** The admin who switched that on, in whose name items move. */
  movesItemsAsUserId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RepositorySummary extends Repository {
  commitCount: number;
  /** Whether commits move items right now. */
  movesItems: boolean;
}

export interface CreateRepositoryInput {
  workspaceId: string;
  name: string;
  provider?: GitProvider;
  externalId: string;
  url: string;
  projectId?: string | null | undefined;
}

export interface Commit {
  id: string;
  workspaceId: string;
  repositoryId: string;
  externalId: string; // Commit SHA
  message: string;
  authorName: string;
  authorEmail: string;
  committedAt: string; // ISO date string
  url: string;
  createdAt: string;
  updatedAt: string;
}

export interface IngestCommitInput {
  workspaceId: string;
  repositoryId: string;
  externalId: string;
  message: string;
  authorName: string;
  authorEmail: string;
  committedAt: string;
  url: string;
}

/** A commit as a push reports it, before it belongs to a repository here. */
export type PushedCommit = Omit<
  IngestCommitInput,
  "workspaceId" | "repositoryId"
>;

export type PullRequestState = "OPEN" | "DRAFT" | "MERGED" | "CLOSED";

export interface PullRequest {
  id: string;
  workspaceId: string;
  repositoryId: string;
  number: number;
  title: string;
  state: PullRequestState;
  /** The GitHub name of who opened it. */
  authorName: string;
  url: string;
  openedAt: string;
  /** When it was merged or closed. */
  closedAt: string | null;
  /** GitHub's own time of the last change. */
  changedAt: string;
}

/** A pull request as GitHub reports it, before it belongs to a repository here. */
export type ReportedPullRequest = Omit<PullRequest, "id" | "workspaceId" | "repositoryId"> & {
  /** Read for the items it names, and not kept. */
  branch: string;
  body: string;
};

export interface CommitWorkItemLink {
  commitId: string;
  workItemId: string;
  workspaceId: string;
  createdAt?: string;
}

export interface CommitAdrLink {
  commitId: string;
  adrId: string;
  workspaceId: string;
  createdAt?: string;
}

export interface CommitTrace {
  commit: Commit;
  workItems: Array<{
    id: string;
    key: string;
    title: string;
    type: string;
    priority: string;
  }>;
  adrs: Array<{
    id: string;
    title: string;
    status: string;
  }>;
}
