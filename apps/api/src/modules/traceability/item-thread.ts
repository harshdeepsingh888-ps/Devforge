import type { AdrStatus } from "../architecture/architecture.types.js";
import type {
  DeploymentEnvironment,
  DeploymentStatus,
  PipelineRunStatus,
} from "../cicd/cicd.types.js";
import type { PullRequest, PullRequestState } from "../git/git.types.js";

export interface ThreadDecision {
  id: string;
  title: string;
  status: AdrStatus;
  decision: string;
}

export interface ThreadDeployment {
  id: string;
  environment: DeploymentEnvironment;
  status: DeploymentStatus;
  deployedAt: string;
}

export interface ThreadBuild {
  id: string;
  pipelineName: string;
  status: PipelineRunStatus;
  startedAt: string;
  /** Newest first. */
  deployments: ThreadDeployment[];
}

/** No email address: everyone in the workspace can read a thread. */
export interface ThreadCommit {
  id: string;
  sha: string;
  message: string;
  authorName: string;
  committedAt: string;
  url: string;
  /** Newest first. */
  builds: ThreadBuild[];
}

export interface ThreadPullRequest {
  id: string;
  number: number;
  title: string;
  state: PullRequestState;
  authorName: string;
  url: string;
  openedAt: string;
  /** When it was merged or closed. */
  closedAt: string | null;
}

/** What is behind a work item: why, which code, and where that code runs. */
export interface ItemThread {
  decisions: ThreadDecision[];
  /** Opened last first, at most THREAD_PULL_REQUEST_LIMIT of them. */
  pullRequests: ThreadPullRequest[];
  /** All that name the item, including any beyond the limit. */
  pullRequestCount: number;
  /** Newest first, at most THREAD_COMMIT_LIMIT of them. */
  commits: ThreadCommit[];
  /** All linked commits, including any beyond the limit. */
  commitCount: number;
}

/** Enough to tell the story without letting one busy item load everything. */
export const THREAD_PULL_REQUEST_LIMIT = 10;
export const THREAD_COMMIT_LIMIT = 20;
export const THREAD_BUILD_LIMIT = 5;
export const THREAD_DEPLOYMENT_LIMIT = 5;

export const threadPullRequest = ({
  id,
  number,
  title,
  state,
  authorName,
  url,
  openedAt,
  closedAt,
}: PullRequest): ThreadPullRequest => ({
  id,
  number,
  title,
  state,
  authorName,
  url,
  openedAt,
  closedAt,
});

export interface ItemThreadRepository {
  findByWorkItem(workspaceId: string, workItemId: string): Promise<ItemThread>;
}
