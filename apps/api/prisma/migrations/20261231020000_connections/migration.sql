-- Assistants that a person let in by signing in ("Allow"), one row each.
-- A new table only: the version before this one keeps working.
CREATE TABLE "Connection" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "clientName" TEXT NOT NULL,
    "clientHash" TEXT NOT NULL,
    "redirectUri" TEXT NOT NULL,
    "codeChallenge" TEXT NOT NULL,
    "generation" INTEGER NOT NULL DEFAULT 0,
    "seenGeneration" INTEGER NOT NULL DEFAULT 0,
    "renewedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "lastUsedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Connection_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Connection_userId_idx" ON "Connection"("userId");
CREATE INDEX "Connection_workspaceId_userId_idx" ON "Connection"("workspaceId", "userId");

-- Points at the membership, so leaving or being removed ends the connection too.
ALTER TABLE "Connection" ADD CONSTRAINT "Connection_workspaceId_userId_fkey" FOREIGN KEY ("workspaceId", "userId") REFERENCES "WorkspaceMember"("workspaceId", "userId") ON DELETE CASCADE ON UPDATE CASCADE;
