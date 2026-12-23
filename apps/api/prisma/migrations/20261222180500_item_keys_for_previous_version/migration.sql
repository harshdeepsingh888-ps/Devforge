-- During a deploy the previous version of the API keeps running against the new
-- schema for about a minute, and after a rollback it runs against it for good. It
-- does not know about item keys, so its inserts leave the two new columns out.
-- These triggers fill them in. The current version always sends both values, and
-- then the triggers do nothing.

-- The rules of src/modules/projects/project-key.ts, once more in SQL.
CREATE FUNCTION "fill_project_key"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  words TEXT[];
  initials TEXT;
  compact TEXT;
  base TEXT;
  suffix INTEGER := 2;
BEGIN
  SELECT COALESCE(array_agg(m[1] ORDER BY position), ARRAY[]::TEXT[])
    INTO words
    FROM regexp_matches(
      upper(regexp_replace(normalize(NEW."name", NFKD), '[\u0300-\u036f]', '', 'g')),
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

  NEW."key" := base;
  WHILE EXISTS (
    SELECT 1 FROM "Project"
    WHERE "workspaceId" = NEW."workspaceId" AND "key" = NEW."key"
  ) LOOP
    NEW."key" := base || suffix;
    suffix := suffix + 1;
  END LOOP;

  RETURN NEW;
END $$;

CREATE TRIGGER "Project_fill_key"
  BEFORE INSERT ON "Project"
  FOR EACH ROW WHEN (NEW."key" IS NULL)
  EXECUTE FUNCTION "fill_project_key"();

-- Takes the number from the same counter as the API does, so the two never clash.
CREATE FUNCTION "fill_work_item_number"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE "Project"
    SET "lastItemNumber" = "lastItemNumber" + 1
    WHERE "id" = NEW."projectId"
    RETURNING "lastItemNumber" INTO NEW."number";

  RETURN NEW;
END $$;

CREATE TRIGGER "WorkItem_fill_number"
  BEFORE INSERT ON "WorkItem"
  FOR EACH ROW WHEN (NEW."number" IS NULL)
  EXECUTE FUNCTION "fill_work_item_number"();
