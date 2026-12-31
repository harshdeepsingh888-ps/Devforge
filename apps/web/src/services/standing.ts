/* Words for the page that says where a project stands. No React. */

import { throughAssistant } from "./activity-labels.ts";
import type { FinishedItem, ProjectRelease, StandingNote, Workspace } from "../types/api.types.ts";

/** The server's limit. */
export const PROJECT_NOTE_MAX_LENGTH = 5_000;

/** With the person in it: someone else may sign in in the same tab. */
export const projectNoteDraftKey = (workspace: Workspace, projectId: string): string =>
  `devforge_project_note_${workspace.membership?.userId}_${workspace.id}_${projectId}`;

/** "Ada", or "Ada through Claude Code". */
export const signature = (
  note: Pick<StandingNote, "by" | "byAssistant" | "assistantName">,
): string => `${note.by ?? "Someone"}${throughAssistant(note)}`;

const DAY_MS = 24 * 60 * 60 * 1000;

const startOfDay = (time: number): number => new Date(time).setHours(0, 0, 0, 0);

/**
 * How long ago, in days: "today", "yesterday", "12 days ago". Someone who comes
 * back asks "how long was I away?" before "on which date?".
 */
export function daysAgo(iso: string | null | undefined, now: Date = new Date()): string {
  const time = Date.parse(iso ?? "");
  if (Number.isNaN(time)) return "";

  // Rounded, because a day is an hour short or long when the clocks change.
  const days = Math.round((startOfDay(now.getTime()) - startOfDay(time)) / DAY_MS);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 60) return `${days} days ago`;
  if (days < 730) return `${Math.round(days / 30.4)} months ago`;
  return `${Math.floor(days / 365)} years ago`;
}

/** How much of a list, newest first, is from after somebody was last here. */
export function countNew(entries: readonly { at: string }[], lastVisit: string): number {
  const since = Date.parse(lastVisit);
  return entries.filter(({ at }) => Date.parse(at) > since).length;
}

/** Splits open work into what has something behind it and what does not. */
export function splitByTrace<T extends { hasNoTrace: boolean }>(
  doing: readonly T[],
): { traced: T[]; silent: T[] } {
  return {
    traced: doing.filter(({ hasNoTrace }) => !hasNoTrace),
    silent: doing.filter(({ hasNoTrace }) => hasNoTrace),
  };
}

/** The first of the last so many days, today counted in, as somebody here sees days. */
export function firstOfLast(days: number, now: Date = new Date()): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - days + 1);
}

/** A release, to paste into a message or into release notes. */
export function releaseAsText(
  projectName: string,
  { name, releasedAt, items }: Pick<ProjectRelease, "name" | "releasedAt"> & {
    items: readonly { title: string }[];
  },
): string {
  const day = new Date(releasedAt).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  return [`${projectName} ${name}, ${day}:`, ...items.map(({ title }) => `- ${title}`)].join("\n");
}

/** What was finished, to paste into a message to somebody without an account here. */
export function finishedAsText(
  projectName: string,
  finished: readonly Pick<FinishedItem, "title">[],
  from: Date,
  to: Date = new Date(),
): string {
  const day = (date: Date, withYear: boolean): string =>
    date.toLocaleDateString(undefined, {
      day: "numeric",
      month: "short",
      ...(withYear && { year: "numeric" }),
    });
  const first = day(from, from.getFullYear() !== to.getFullYear());
  return [
    `${projectName}, finished from ${first} to ${day(to, true)}:`,
    ...finished.map(({ title }) => `- ${title}`),
  ].join("\n");
}
