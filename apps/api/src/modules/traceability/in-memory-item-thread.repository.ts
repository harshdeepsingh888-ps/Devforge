import type { ArchitectureLinkRepository } from "../architecture/repositories/architecture-link.repository.js";
import type { ArchitectureDecisionRepository } from "../architecture/repositories/architecture.repository.js";
import type { DeploymentRepository } from "../cicd/repositories/deployment.repository.js";
import type { PipelineRunRepository } from "../cicd/repositories/pipeline-run.repository.js";
import type { PipelineRepository } from "../cicd/repositories/pipeline.repository.js";
import type { CommitRepository } from "../git/repositories/commit.repository.js";
import type { GitLinkRepository } from "../git/repositories/git-link.repository.js";
import type { PullRequestRepository } from "../git/repositories/pull-request.repository.js";
import {
  THREAD_BUILD_LIMIT,
  THREAD_COMMIT_LIMIT,
  THREAD_DEPLOYMENT_LIMIT,
  THREAD_PULL_REQUEST_LIMIT,
  threadPullRequest,
  type ItemThread,
  type ItemThreadRepository,
  type ThreadBuild,
} from "./item-thread.js";

export interface ItemThreadSources {
  adrs: ArchitectureDecisionRepository;
  architectureLinks: ArchitectureLinkRepository;
  commits: CommitRepository;
  gitLinks: GitLinkRepository;
  pullRequests: PullRequestRepository;
  pipelines: PipelineRepository;
  runs: PipelineRunRepository;
  deployments: DeploymentRepository;
}

const newestFirst = (a: string, b: string): number =>
  Date.parse(b) - Date.parse(a);

export class InMemoryItemThreadRepository implements ItemThreadRepository {
  constructor(private readonly sources: ItemThreadSources) {}

  async findByWorkItem(
    workspaceId: string,
    workItemId: string,
  ): Promise<ItemThread> {
    const { adrs, architectureLinks, commits, gitLinks, pullRequests } = this.sources;

    const adrLinks = await architectureLinks.findAdrsByWorkItem(
      workspaceId,
      workItemId,
    );
    const decisions = await Promise.all(
      adrLinks.map((link) => adrs.findById(workspaceId, link.adrId)),
    );

    const commitLinks = await gitLinks.getCommitsForWorkItem(
      workItemId,
      workspaceId,
    );
    const linked = (
      await Promise.all(
        commitLinks.map((link) => commits.findById(workspaceId, link.commitId)),
      )
    )
      .filter((commit) => commit !== null)
      .sort((a, b) => newestFirst(a.committedAt, b.committedAt));

    const pulls = await pullRequests.findByWorkItem(
      workspaceId,
      workItemId,
      THREAD_PULL_REQUEST_LIMIT,
    );

    return {
      pullRequests: pulls.pullRequests.map(threadPullRequest),
      pullRequestCount: pulls.count,
      decisions: decisions
        .filter((adr) => adr !== null)
        .map(({ id, title, status, decision }) => ({
          id,
          title,
          status,
          decision,
        })),
      commits: await Promise.all(
        linked.slice(0, THREAD_COMMIT_LIMIT).map(async (commit) => ({
          id: commit.id,
          sha: commit.externalId,
          message: commit.message,
          authorName: commit.authorName,
          committedAt: commit.committedAt,
          url: commit.url,
          builds: await this.buildsOf(workspaceId, commit.id),
        })),
      ),
      commitCount: linked.length,
    };
  }

  private async buildsOf(
    workspaceId: string,
    commitId: string,
  ): Promise<ThreadBuild[]> {
    const { runs, pipelines, deployments } = this.sources;
    const ofCommit = (await runs.findByCommit(workspaceId, commitId))
      .sort((a, b) => newestFirst(a.startedAt, b.startedAt))
      .slice(0, THREAD_BUILD_LIMIT);

    return Promise.all(
      ofCommit.map(async (run) => {
        const pipeline = await pipelines.findById(workspaceId, run.pipelineId);
        const released = await deployments.findByPipelineRun(
          workspaceId,
          run.id,
        );

        return {
          id: run.id,
          pipelineName: pipeline?.name ?? "",
          status: run.status,
          startedAt: run.startedAt,
          deployments: released
            .sort((a, b) => newestFirst(a.deployedAt, b.deployedAt))
            .slice(0, THREAD_DEPLOYMENT_LIMIT)
            .map(({ id, environment, status, deployedAt }) => ({
              id,
              environment,
              status,
              deployedAt,
            })),
        };
      }),
    );
  }
}
