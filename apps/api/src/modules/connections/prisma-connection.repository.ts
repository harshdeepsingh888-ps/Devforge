import type { PrismaClient } from "../../generated/prisma/client.js";
import { whyNotAllowed } from "../account/asking-session.js";
import type {
  Connection,
  ConnectionRepository,
  ConnectionState,
  NewConnection,
} from "./connection.repository.js";

export class PrismaConnectionRepository implements ConnectionRepository {
  constructor(private readonly database: PrismaClient) {}

  async create(
    { sessionId, ...connection }: NewConnection,
    limit: number,
  ): Promise<{ id: string } | "SIGNED_OUT" | "NOT_A_MEMBER" | "TOO_MANY"> {
    const { userId, workspaceId, clientHash } = connection;

    return this.database.$transaction(async (transaction) => {
      const refusal = await whyNotAllowed(transaction, { userId, sessionId, workspaceId });
      if (refusal) return refusal;

      await transaction.connection.deleteMany({
        where: {
          userId,
          OR: [{ expiresAt: { lte: new Date() } }, { workspaceId, clientHash }],
        },
      });
      if ((await transaction.connection.count({ where: { userId } })) >= limit) {
        return "TOO_MANY";
      }
      return transaction.connection.create({ data: connection, select: { id: true } });
    });
  }

  find(id: string): Promise<ConnectionState | null> {
    return this.database.connection.findUnique({ where: { id } });
  }

  async renew(id: string, fromGeneration: number, now: Date, expiresAt: Date): Promise<boolean> {
    const { count } = await this.database.connection.updateMany({
      where: { id, generation: fromGeneration, expiresAt: { gt: now } },
      data: { generation: fromGeneration + 1, renewedAt: now, expiresAt },
    });
    return count > 0;
  }

  async noteUse(id: string, generation: number, now: Date): Promise<void> {
    // updateMany: it may be ended in between, which is not an error.
    await this.database.connection.updateMany({
      where: { id, seenGeneration: { lte: generation } },
      data: { seenGeneration: generation, lastUsedAt: now },
    });
  }

  async listForUser(userId: string): Promise<Connection[]> {
    const rows = await this.database.connection.findMany({
      where: { userId, generation: { gt: 0 }, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        workspaceId: true,
        clientName: true,
        lastUsedAt: true,
        createdAt: true,
        member: { select: { workspace: { select: { name: true } } } },
      },
    });
    return rows.map(({ member, lastUsedAt, createdAt, ...rest }) => ({
      ...rest,
      workspaceName: member.workspace.name,
      lastUsedAt: lastUsedAt?.toISOString() ?? null,
      createdAt: createdAt.toISOString(),
    }));
  }

  async end(id: string): Promise<void> {
    await this.database.connection.deleteMany({ where: { id } });
  }

  async endForUser(userId: string, id: string): Promise<boolean> {
    const { count } = await this.database.connection.deleteMany({ where: { id, userId } });
    return count > 0;
  }
}
