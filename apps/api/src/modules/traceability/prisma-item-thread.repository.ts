import type { PrismaClient } from "../../generated/prisma/client.js";
import { PrismaPullRequestRepository } from "../git/repositories/prisma/prisma-pull-request.repository.js";
import {
  THREAD_BUILD_LIMIT,
  THREAD_COMMIT_LIMIT,
  THREAD_DEPLOYMENT_LIMIT,
  THREAD_PULL_REQUEST_LIMIT,
  threadPullRequest,
  type ItemThread,
  type ItemThreadRepository,
} from "./item-thread.js";

export class PrismaItemThreadRepository implements ItemThreadRepository {
  private readonly pullRequests: PrismaPullRequestRepository;

  constructor(private readonly prisma: PrismaClient) {
    this.pullRequests = new PrismaPullRequestRepository(prisma);
  }

  async findByWorkItem(
    workspaceId: string,
    workItemId: string,
  ): Promise<ItemThread> {
    const linkedCommits = {
      workspaceId,
      workItemLinks: { some: { workspaceId, workItemId } },
    };

    const [adrLinks, commits, commitCount, pulls] = await Promise.all([
      this.prisma.adrWorkItemLink.findMany({
        where: { workspaceId, workItemId, adr: { workspaceId } },
        orderBy: { createdAt: "asc" },
        select: {
          adr: {
            select: { id: true, title: true, status: true, decision: true },
          },
        },
      }),
      this.prisma.commit.findMany({
        where: linkedCommits,
        orderBy: { committedAt: "desc" },
        take: THREAD_COMMIT_LIMIT,
        select: {
          id: true,
          externalId: true,
          message: true,
          authorName: true,
          committedAt: true,
          url: true,
          pipelineRuns: {
            where: { workspaceId },
            orderBy: { startedAt: "desc" },
            take: THREAD_BUILD_LIMIT,
            select: {
              id: true,
              status: true,
              startedAt: true,
              pipeline: { select: { name: true } },
              deployments: {
                where: { workspaceId },
                orderBy: { deployedAt: "desc" },
                take: THREAD_DEPLOYMENT_LIMIT,
                select: {
                  id: true,
                  environment: true,
                  status: true,
                  deployedAt: true,
                },
              },
            },
          },
        },
      }),
      this.prisma.commit.count({ where: linkedCommits }),
      this.pullRequests.findByWorkItem(workspaceId, workItemId, THREAD_PULL_REQUEST_LIMIT),
    ]);

    return {
      decisions: adrLinks.map((link) => link.adr),
      pullRequests: pulls.pullRequests.map(threadPullRequest),
      pullRequestCount: pulls.count,
      commits: commits.map(({ externalId, pipelineRuns, ...commit }) => ({
        ...commit,
        sha: externalId,
        committedAt: commit.committedAt.toISOString(),
        builds: pipelineRuns.map(({ pipeline, deployments, ...run }) => ({
          ...run,
          pipelineName: pipeline.name,
          startedAt: run.startedAt.toISOString(),
          deployments: deployments.map((deployment) => ({
            ...deployment,
            deployedAt: deployment.deployedAt.toISOString(),
          })),
        })),
      })),
      commitCount,
    };
  }
}
