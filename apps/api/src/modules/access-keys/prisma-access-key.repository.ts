import type { PrismaClient } from "../../generated/prisma/client.js";
import type {
  AccessKey,
  AccessKeyRepository,
  KeyHolder,
  NewAccessKey,
} from "./access-key.repository.js";

/** Close enough for "last used", and saves a write on most calls. */
const USED_AGAIN_AFTER_MS = 5 * 60 * 1000;

const SHOWN = {
  id: true,
  workspaceId: true,
  name: true,
  lastUsedAt: true,
  createdAt: true,
  member: { select: { workspace: { select: { name: true } } } },
} as const;

interface ShownRow {
  id: string;
  workspaceId: string;
  name: string;
  lastUsedAt: Date | null;
  createdAt: Date;
  member: { workspace: { name: string } };
}

const toAccessKey = ({ member, lastUsedAt, createdAt, ...rest }: ShownRow): AccessKey => ({
  ...rest,
  workspaceName: member.workspace.name,
  lastUsedAt: lastUsedAt?.toISOString() ?? null,
  createdAt: createdAt.toISOString(),
});

export class PrismaAccessKeyRepository implements AccessKeyRepository {
  constructor(private readonly database: PrismaClient) {}

  async create(
    { sessionId, ...key }: NewAccessKey,
    limit: number,
  ): Promise<AccessKey | "SIGNED_OUT" | "NOT_A_MEMBER" | "TOO_MANY"> {
    const { userId, workspaceId } = key;

    return this.database.$transaction(async (transaction) => {
      // A password change updates this row first, so the two take turns. Without
      // it, someone signed out by that change could still leave a key behind.
      await transaction.$queryRaw`SELECT 1 FROM "User" WHERE "id" = ${userId} FOR UPDATE`;

      const session = await transaction.session.count({
        where: { id: sessionId, userId, status: "ACTIVE", expiresAt: { gt: new Date() } },
      });
      if (session === 0) return "SIGNED_OUT";

      const membership = await transaction.workspaceMember.count({
        where: { workspaceId, userId },
      });
      if (membership === 0) return "NOT_A_MEMBER";

      if ((await transaction.accessKey.count({ where: { userId } })) >= limit) {
        return "TOO_MANY";
      }
      return toAccessKey(await transaction.accessKey.create({ data: key, select: SHOWN }));
    });
  }

  async listForUser(userId: string): Promise<AccessKey[]> {
    const keys = await this.database.accessKey.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      select: SHOWN,
    });
    return keys.map(toAccessKey);
  }

  async delete(userId: string, keyId: string): Promise<boolean> {
    const { count } = await this.database.accessKey.deleteMany({
      where: { id: keyId, userId },
    });
    return count > 0;
  }

  async findHolder(keyHash: string): Promise<KeyHolder | null> {
    const key = await this.database.accessKey.findUnique({
      where: { keyHash },
      select: { id: true, userId: true, workspaceId: true, lastUsedAt: true },
    });
    if (!key) return null;

    const now = Date.now();
    if (!key.lastUsedAt || now - key.lastUsedAt.getTime() > USED_AGAIN_AFTER_MS) {
      // updateMany: the key may be deleted in between, which is not an error.
      await this.database.accessKey.updateMany({
        where: { id: key.id },
        data: { lastUsedAt: new Date(now) },
      });
    }
    return { keyId: key.id, userId: key.userId, workspaceId: key.workspaceId };
  }
}
