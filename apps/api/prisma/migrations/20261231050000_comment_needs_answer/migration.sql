-- A comment that asks for an answer nobody has given yet.
-- A default only: the version before this one keeps working.
ALTER TABLE "Comment" ADD COLUMN "needsAnswer" BOOLEAN NOT NULL DEFAULT false;
