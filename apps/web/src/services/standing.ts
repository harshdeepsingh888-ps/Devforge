/* Words for the page that says where a project stands. No React. */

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

/** Splits open work into what has something behind it and what does not. */
export function splitByTrace<T extends { hasNoTrace: boolean }>(
  doing: readonly T[],
): { traced: T[]; silent: T[] } {
  return {
    traced: doing.filter(({ hasNoTrace }) => !hasNoTrace),
    silent: doing.filter(({ hasNoTrace }) => hasNoTrace),
  };
}
