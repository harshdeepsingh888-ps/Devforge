-- Whether an assistant made a release for its author, and which one. Existing releases were
-- made by hand, which is what the default says.
ALTER TABLE "ProjectRelease" ADD COLUMN "byAssistant" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "assistantName" TEXT;
