-- The keys an item had before it moved to another project, so that they go on finding it.
-- A new table only: the version before this one keeps working.
CREATE TABLE "WorkItemFormerKey" (
    "projectId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "workItemId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WorkItemFormerKey_pkey" PRIMARY KEY ("projectId","number")
);

CREATE INDEX "WorkItemFormerKey_workItemId_idx" ON "WorkItemFormerKey"("workItemId");

ALTER TABLE "WorkItemFormerKey" ADD CONSTRAINT "WorkItemFormerKey_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WorkItemFormerKey" ADD CONSTRAINT "WorkItemFormerKey_workItemId_fkey" FOREIGN KEY ("workItemId") REFERENCES "WorkItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
