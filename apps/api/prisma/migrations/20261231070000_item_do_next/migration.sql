-- Since when somebody wants an item done next.
-- A new, empty column: the version before this one keeps working.
ALTER TABLE "WorkItem" ADD COLUMN "nextSince" TIMESTAMP(3);
