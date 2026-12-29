import type { AdrStatus } from "../architecture/architecture.types.js";
import type {
  DeploymentEnvironment,
  DeploymentStatus,
  PipelineRunStatus,
} from "../cicd/cicd.types.js";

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

/** What is behind a work item: why, which code, and where that code runs. */
export interface ItemThread {
  decisions: ThreadDecision[];
  /** Newest first, at most THREAD_COMMIT_LIMIT of them. */
  commits: ThreadCommit[];
  /** All linked commits, including any beyond the limit. */
  commitCount: number;
}

/** Enough to tell the story without letting one busy item load everything. */
export const THREAD_COMMIT_LIMIT = 20;
export const THREAD_BUILD_LIMIT = 5;
export const THREAD_DEPLOYMENT_LIMIT = 5;

export interface ItemThreadRepository {
  findByWorkItem(workspaceId: string, workItemId: string): Promise<ItemThread>;
}
