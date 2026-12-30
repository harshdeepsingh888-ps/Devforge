-- Whether an assistant wrote the proposal, and which one. As in "Comment".
-- A default and an empty column only: the version before this one keeps working.
ALTER TABLE "ArchitectureDecision" ADD COLUMN "byAssistant" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "ArchitectureDecision" ADD COLUMN "assistantName" TEXT;
