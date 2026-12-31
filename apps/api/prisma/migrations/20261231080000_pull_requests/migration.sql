-- Pull requests as GitHub reports them, and the items they name.
-- New tables only: the version before this one keeps working.
CREATE TYPE "PullRequestState" AS ENUM ('OPEN', 'DRAFT', 'MERGED', 'CLOSED');

CREATE TABLE "PullRequest" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "repositoryId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "state" "PullRequestState" NOT NULL,
    "authorName" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "openedAt" TIMESTAMP(3) NOT NULL,
    "closedAt" TIMESTAMP(3),
    "changedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PullRequest_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PullRequestWorkItemLink" (
    "pullRequestId" TEXT NOT NULL,
    "workItemId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PullRequestWorkItemLink_pkey" PRIMARY KEY ("pullRequestId","workItemId")
);

CREATE UNIQUE INDEX "PullRequest_repositoryId_number_key" ON "PullRequest"("repositoryId", "number");
CREATE INDEX "PullRequest_workspaceId_idx" ON "PullRequest"("workspaceId");
CREATE INDEX "PullRequestWorkItemLink_workspaceId_idx" ON "PullRequestWorkItemLink"("workspaceId");
CREATE INDEX "PullRequestWorkItemLink_workItemId_idx" ON "PullRequestWorkItemLink"("workItemId");

ALTER TABLE "PullRequest" ADD CONSTRAINT "PullRequest_repositoryId_fkey" FOREIGN KEY ("repositoryId") REFERENCES "Repository"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PullRequestWorkItemLink" ADD CONSTRAINT "PullRequestWorkItemLink_pullRequestId_fkey" FOREIGN KEY ("pullRequestId") REFERENCES "PullRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PullRequestWorkItemLink" ADD CONSTRAINT "PullRequestWorkItemLink_workItemId_fkey" FOREIGN KEY ("workItemId") REFERENCES "WorkItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
