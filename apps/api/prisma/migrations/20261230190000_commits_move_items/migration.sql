-- Lets a repository's commits move the items they name, once an admin switches it on.
-- Only new, empty columns: nothing is on until then, and the version before this one
-- keeps working.
ALTER TABLE "Repository" ADD COLUMN "movesItemsSince" TIMESTAMP(3);
ALTER TABLE "Repository" ADD COLUMN "movesItemsAsUserId" TEXT;
ALTER TABLE "Repository" ADD CONSTRAINT "Repository_movesItemsAsUserId_fkey" FOREIGN KEY ("movesItemsAsUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "CommitWorkItemLink" ADD COLUMN "closeHandledAt" TIMESTAMP(3);
