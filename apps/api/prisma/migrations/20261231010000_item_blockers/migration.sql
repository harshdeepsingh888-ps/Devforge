-- Which item has to wait for which. Deleting either one takes the pair with it.
CREATE TABLE "WorkItemBlocker" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "workItemId" TEXT NOT NULL,
    "blockerId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WorkItemBlocker_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "WorkItemBlocker_not_itself" CHECK ("workItemId" <> "blockerId")
);

CREATE UNIQUE INDEX "WorkItemBlocker_workItemId_blockerId_key" ON "WorkItemBlocker"("workItemId", "blockerId");
CREATE INDEX "WorkItemBlocker_blockerId_idx" ON "WorkItemBlocker"("blockerId");
CREATE INDEX "WorkItemBlocker_workspaceId_idx" ON "WorkItemBlocker"("workspaceId");

ALTER TABLE "WorkItemBlocker" ADD CONSTRAINT "WorkItemBlocker_workItemId_fkey" FOREIGN KEY ("workItemId") REFERENCES "WorkItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WorkItemBlocker" ADD CONSTRAINT "WorkItemBlocker_blockerId_fkey" FOREIGN KEY ("blockerId") REFERENCES "WorkItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
