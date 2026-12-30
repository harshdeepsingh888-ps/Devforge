-- Which assistant wrote it, such as "Claude Code". Empty for people and for access keys.
-- New empty columns only: the version before this one keeps working.
ALTER TABLE "Comment" ADD COLUMN "assistantName" TEXT;
ALTER TABLE "ProjectNote" ADD COLUMN "assistantName" TEXT;
