import type { Prisma } from "../../generated/prisma/client.js";

/**
 * Why this session may not let a tool into the workspace, or null when it may.
 * Call it first in the transaction that creates the key or the connection.
 */
export async function whyNotAllowed(
  transaction: Prisma.TransactionClient,
  asking: { userId: string; sessionId: string; workspaceId: string },
): Promise<"SIGNED_OUT" | "NOT_A_MEMBER" | null> {
  const { userId, sessionId, workspaceId } = asking;
  // A password change updates this row first, so the two take turns. Without it,
  // someone signed out by that change could still leave a way in behind.
  await transaction.$queryRaw`SELECT 1 FROM "User" WHERE "id" = ${userId} FOR UPDATE`;

  const session = await transaction.session.count({
    where: { id: sessionId, userId, status: "ACTIVE", expiresAt: { gt: new Date() } },
  });
  if (session === 0) return "SIGNED_OUT";

  const membership = await transaction.workspaceMember.count({ where: { workspaceId, userId } });
  return membership === 0 ? "NOT_A_MEMBER" : null;
}
