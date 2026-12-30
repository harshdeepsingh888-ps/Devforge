-- Keys that let a tool such as Claude act for one member in one workspace.
-- A new table only: the version before this one keeps working.
CREATE TABLE "AccessKey" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "keyHash" TEXT NOT NULL,
    "lastUsedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AccessKey_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AccessKey_keyHash_key" ON "AccessKey"("keyHash");
CREATE INDEX "AccessKey_userId_idx" ON "AccessKey"("userId");
CREATE INDEX "AccessKey_workspaceId_userId_idx" ON "AccessKey"("workspaceId", "userId");

-- Points at the membership, so leaving or being removed ends the key too.
ALTER TABLE "AccessKey" ADD CONSTRAINT "AccessKey_workspaceId_userId_fkey" FOREIGN KEY ("workspaceId", "userId") REFERENCES "WorkspaceMember"("workspaceId", "userId") ON DELETE CASCADE ON UPDATE CASCADE;
