-- A day on the calendar, the same one everywhere, so it has no time and no zone.
ALTER TABLE "WorkItem" ADD COLUMN "dueDate" DATE;
