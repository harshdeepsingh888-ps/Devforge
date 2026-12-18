import type { PrismaClient } from "../../generated/prisma/client.js";
import { prisma } from "../../infrastructure/database/prisma.js";
import type { DemoRepository } from "./demo.repository.js";

type DemoDatabaseClient = Pick<
  PrismaClient,
  "user" | "workspace" | "$transaction"
>;

export class PrismaDemoRepository implements DemoRepository {
  constructor(
    private readonly database: DemoDatabaseClient = prisma,
  ) {}

  async countUsersExpiringAfter(moment: Date): Promise<number> {
    return this.database.user.count({
      where: { demoExpiresAt: { gt: moment } },
    });
  }

  async purgeExpired(now: Date, limit: number): Promise<number> {
    const expired = await this.database.user.findMany({
      where: { demoExpiresAt: { not: null, lte: now } },
      orderBy: { demoExpiresAt: "asc" },
      take: limit,
      select: { id: true },
    });

    if (expired.length === 0) {
      return 0;
    }

    const userIds = expired.map((user) => user.id);

    // Only workspaces whose every member is a demo account. A real person who
    // was invited into a demo workspace keeps it (and it stays reachable to
    // them); only the demo accounts around it go.
    const workspaces = await this.database.workspace.findMany({
      where: {
        members: {
          some: { userId: { in: userIds } },
          none: { user: { demoExpiresAt: null } },
        },
      },
      select: { id: true },
    });

    const workspaceIds = workspaces.map((workspace) => workspace.id);

    // Deleting a workspace cascades to its projects, workflows, work items,
    // comments and history, and deleting a user cascades to their sessions and
    // memberships. One transaction, so a half-swept demo is never left behind.
    await this.database.$transaction([
      this.database.workspace.deleteMany({
        where: { id: { in: workspaceIds } },
      }),
      // Repeats the marker so that a mistake above can never delete a real
      // account: a null demoExpiresAt is never matched.
      this.database.user.deleteMany({
        where: { id: { in: userIds }, demoExpiresAt: { not: null } },
      }),
    ]);

    return userIds.length;
  }
}
