-- The project a repository belongs to, once somebody has chosen it.
-- A new, empty column: the version before this one keeps working.
ALTER TABLE "Repository" ADD COLUMN "projectId" TEXT;

CREATE INDEX "Repository_projectId_idx" ON "Repository"("projectId");

-- Deleting a project leaves the repository, its commits and their builds.
ALTER TABLE "Repository" ADD CONSTRAINT "Repository_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;
