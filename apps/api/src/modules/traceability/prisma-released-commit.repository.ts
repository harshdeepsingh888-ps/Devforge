import type { PrismaClient } from "../../generated/prisma/client.js";
import type { ReleasedCommit, ReleasedCommitRepository } from "./release.js";

export class PrismaReleasedCommitRepository implements ReleasedCommitRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findByIds(
    workspaceId: string,
    commitIds: string[],
  ): Promise<ReleasedCommit[]> {
    const commits = await this.prisma.commit.findMany({
      where: { workspaceId, id: { in: commitIds } },
      select: {
        id: true,
        externalId: true,
        message: true,
        authorName: true,
        url: true,
        workItemLinks: {
          where: { workspaceId, workItem: { workspaceId } },
          orderBy: { createdAt: "asc" },
          select: {
            workItem: { select: { id: true, projectId: true, title: true } },
          },
        },
      },
    });

    return commits.map(({ externalId, workItemLinks, ...commit }) => ({
      ...commit,
      sha: externalId,
      workItems: workItemLinks.map((link) => link.workItem),
    }));
  }
}
