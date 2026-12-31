-- Versions of a project that somebody released, and what was finished for each.
-- New tables only: the version before this one keeps working.
CREATE TABLE "ProjectRelease" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "authorUserId" TEXT,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectRelease_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ProjectReleaseItem" (
    "releaseId" TEXT NOT NULL,
    "workItemId" TEXT NOT NULL,

    CONSTRAINT "ProjectReleaseItem_pkey" PRIMARY KEY ("releaseId","workItemId")
);

CREATE UNIQUE INDEX "ProjectRelease_projectId_name_key" ON "ProjectRelease"("projectId", "name");
CREATE INDEX "ProjectRelease_workspaceId_projectId_createdAt_idx" ON "ProjectRelease"("workspaceId", "projectId", "createdAt");
CREATE INDEX "ProjectRelease_authorUserId_idx" ON "ProjectRelease"("authorUserId");
CREATE INDEX "ProjectReleaseItem_workItemId_idx" ON "ProjectReleaseItem"("workItemId");

ALTER TABLE "ProjectRelease" ADD CONSTRAINT "ProjectRelease_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProjectRelease" ADD CONSTRAINT "ProjectRelease_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProjectRelease" ADD CONSTRAINT "ProjectRelease_authorUserId_fkey" FOREIGN KEY ("authorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ProjectReleaseItem" ADD CONSTRAINT "ProjectReleaseItem_releaseId_fkey" FOREIGN KEY ("releaseId") REFERENCES "ProjectRelease"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProjectReleaseItem" ADD CONSTRAINT "ProjectReleaseItem_workItemId_fkey" FOREIGN KEY ("workItemId") REFERENCES "WorkItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
