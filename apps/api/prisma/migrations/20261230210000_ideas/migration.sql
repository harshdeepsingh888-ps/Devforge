-- An item can be an idea: written down, but not decided on. Empty means it is work.
ALTER TABLE "WorkItem" ADD COLUMN "ideaSince" TIMESTAMP(3);
