-- Readable work item keys: a short project key plus a number per project ("CR-42").
-- The columns are added empty, filled for the rows that already exist, and only
-- then made required and unique.

-- AlterTable
ALTER TABLE "Project" ADD COLUMN "key" TEXT;
ALTER TABLE "Project" ADD COLUMN "lastItemNumber" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "WorkItem" ADD COLUMN "number" INTEGER;

-- Give every existing project a key made from its name, by the same rules as
-- src/modules/projects/project-key.ts. Oldest first, so the oldest project keeps
-- the plain key when two would get the same one.
DO $$
DECLARE
  project RECORD;
  words TEXT[];
  initials TEXT;
  compact TEXT;
  base TEXT;
  candidate TEXT;
  suffix INTEGER;
BEGIN
  FOR project IN SELECT "id", "workspaceId", "name" FROM "Project" ORDER BY "createdAt", "id" LOOP
    SELECT COALESCE(array_agg(m[1] ORDER BY position), ARRAY[]::TEXT[])
      INTO words
      FROM regexp_matches(
        upper(regexp_replace(normalize(project."name", NFKD), '[\u0300-\u036f]', '', 'g')),
        '([A-Z0-9]+)', 'g'
      ) WITH ORDINALITY AS found(m, position);

    SELECT COALESCE(string_agg(left(word, 1), '' ORDER BY position), '')
      INTO initials
      FROM unnest(words) WITH ORDINALITY AS listed(word, position);

    initials := left(regexp_replace(initials, '^[0-9]+', ''), 4);
    compact := left(regexp_replace(array_to_string(words, ''), '^[0-9]+', ''), 3);

    base := CASE
      WHEN length(initials) >= 2 THEN initials
      WHEN length(compact) >= 2 THEN compact
      ELSE 'PRJ'
    END;

    candidate := base;
    suffix := 2;
    WHILE EXISTS (
      SELECT 1 FROM "Project"
      WHERE "workspaceId" = project."workspaceId" AND "key" = candidate
    ) LOOP
      candidate := base || suffix;
      suffix := suffix + 1;
    END LOOP;

    UPDATE "Project" SET "key" = candidate WHERE "id" = project."id";
  END LOOP;
END $$;

-- Number existing items in the order they were created, from 1 in each project.
UPDATE "WorkItem" AS item
SET "number" = numbered."number"
FROM (
  SELECT "id", row_number() OVER (PARTITION BY "projectId" ORDER BY "createdAt", "id")::INTEGER AS "number"
  FROM "WorkItem"
) AS numbered
WHERE item."id" = numbered."id";

UPDATE "Project" AS project
SET "lastItemNumber" = highest."number"
FROM (
  SELECT "projectId", max("number") AS "number" FROM "WorkItem" GROUP BY "projectId"
) AS highest
WHERE project."id" = highest."projectId";

-- AlterTable
ALTER TABLE "Project" ALTER COLUMN "key" SET NOT NULL;
ALTER TABLE "WorkItem" ALTER COLUMN "number" SET NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "Project_workspaceId_key_key" ON "Project"("workspaceId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "WorkItem_projectId_number_key" ON "WorkItem"("projectId", "number");
