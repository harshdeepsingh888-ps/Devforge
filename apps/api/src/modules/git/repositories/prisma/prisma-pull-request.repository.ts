import type { PrismaClient } from "../../../../generated/prisma/client.js";
import type { PullRequest } from "../../git.types.js";
import type { PullRequestRepository } from "../pull-request.repository.js";

export class PrismaPullRequestRepository implements PullRequestRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async save(pullRequest: PullRequest, workItemIds: string[]): Promise<boolean> {
    const { id, workspaceId, repositoryId, number, ...reported } = pullRequest;
    const content = {
      ...reported,
      openedAt: new Date(reported.openedAt),
      closedAt: reported.closedAt ? new Date(reported.closedAt) : null,
      changedAt: new Date(reported.changedAt),
    };

    return this.prisma.$transaction(async (tx) => {
      const { count: created } = await tx.pullRequest.createMany({
        data: [{ id, workspaceId, repositoryId, number, ...content }],
        skipDuplicates: true,
      });
      if (created === 0) {
        // Also makes a second report of the same one wait until this is through.
        const { count: updated } = await tx.pullRequest.updateMany({
          where: { repositoryId, number, changedAt: { lte: content.changedAt } },
          data: content,
        });
        if (updated === 0) return false;
      }

      const stored = await tx.pullRequest.findUniqueOrThrow({
        where: { repositoryId_number: { repositoryId, number } },
        select: { id: true },
      });
      await tx.pullRequestWorkItemLink.deleteMany({
        where: { pullRequestId: stored.id, workItemId: { notIn: workItemIds } },
      });
      if (workItemIds.length > 0) {
        await tx.pullRequestWorkItemLink.createMany({
          data: workItemIds.map((workItemId) => ({
            pullRequestId: stored.id,
            workItemId,
            workspaceId,
          })),
          skipDuplicates: true,
        });
      }
      return true;
    });
  }

  async findChangeTimes(repositoryId: string, numbers: number[]): Promise<Map<number, string>> {
    const found = await this.prisma.pullRequest.findMany({
      where: { repositoryId, number: { in: numbers } },
      select: { number: true, changedAt: true },
    });
    return new Map(found.map(({ number, changedAt }) => [number, changedAt.toISOString()]));
  }

  async findByWorkItem(
    workspaceId: string,
    workItemId: string,
    limit: number,
  ): Promise<{ pullRequests: PullRequest[]; count: number }> {
    const where = { workspaceId, workItemLinks: { some: { workspaceId, workItemId } } };
    const [found, count] = await Promise.all([
      this.prisma.pullRequest.findMany({
        where,
        orderBy: [{ openedAt: "desc" }, { number: "desc" }],
        take: limit,
        omit: { createdAt: true, updatedAt: true },
      }),
      this.prisma.pullRequest.count({ where }),
    ]);

    return {
      pullRequests: found.map((pullRequest) => ({
        ...pullRequest,
        openedAt: pullRequest.openedAt.toISOString(),
        closedAt: pullRequest.closedAt?.toISOString() ?? null,
        changedAt: pullRequest.changedAt.toISOString(),
      })),
      count,
    };
  }
}
