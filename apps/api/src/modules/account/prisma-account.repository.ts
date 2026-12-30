import type { PrismaClient } from "../../generated/prisma/client.js";
import { prisma } from "../../infrastructure/database/prisma.js";
import type { AuthUser } from "../auth/auth.types.js";
import { toAuthUser } from "../auth/mappers/user.mapper.js";
import type { AccountRepository, EndedAccess, PasswordChange } from "./account.repository.js";

export class PrismaAccountRepository implements AccountRepository {
  constructor(private readonly database: PrismaClient = prisma) {}

  async findById(userId: string): Promise<AuthUser | null> {
    const user = await this.database.user.findUnique({ where: { id: userId } });
    return user ? toAuthUser(user) : null;
  }

  async rename(userId: string, displayName: string): Promise<AuthUser | null> {
    const { count } = await this.database.user.updateMany({
      where: { id: userId },
      data: { displayName },
    });
    return count === 0 ? null : this.findById(userId);
  }

  async changePassword(change: PasswordChange): Promise<EndedAccess | null> {
    const { userId, sessionId, currentPasswordHash, newPasswordHash } = change;

    return this.database.$transaction(async (transaction) => {
      const asking = await transaction.session.count({
        where: {
          id: sessionId,
          userId,
          status: "ACTIVE",
          expiresAt: { gt: new Date() },
        },
      });
      if (asking === 0) return null;

      // Naming the old hash makes two changes at once take turns: the second
      // finds a different one and changes nothing.
      const { count } = await transaction.user.updateMany({
        where: { id: userId, passwordHash: currentPasswordHash },
        data: { passwordHash: newPasswordHash },
      });
      if (count === 0) return null;

      const ended = await transaction.session.updateMany({
        where: { userId, status: "ACTIVE", id: { not: sessionId } },
        data: { status: "REVOKED" },
      });
      const keys = await transaction.accessKey.deleteMany({ where: { userId } });
      const connections = await transaction.connection.deleteMany({ where: { userId } });
      return {
        endedSessions: ended.count,
        deletedKeys: keys.count,
        endedConnections: connections.count,
      };
    });
  }
}
