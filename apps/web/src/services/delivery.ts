/* Words and positions for the Delivery screen. No React, so it is testable. */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const PERIODS = [7, 30, 90] as const;
export type Period = (typeof PERIODS)[number];

/** At most one decimal, and none once the number is big enough to not need it. */
const short = (value: number): string =>
  String(value < 10 ? Math.round(value * 10) / 10 : Math.round(value));

const count = (value: number, unit: string): string => {
  const text = short(value);
  return `${text} ${unit}${text === "1" ? "" : "s"}`;
};

/** How long something took, in the largest unit that keeps it readable. */
export function formatDuration(ms: number): string {
  if (ms < MINUTE) return "under a minute";
  if (ms < 59.5 * MINUTE) return `${Math.round(ms / MINUTE)} min`;
  if (ms < 2 * DAY) return count(ms / HOUR, "hour");
  return count(ms / DAY, "day");
}

/** How often, said so that it adds to the plain count. One release has no pace. */
export function formatPace(releases: number, days: number): string | null {
  if (releases < 2) return null;
  const gap = days / releases;
  if (gap >= 1.5) return `one every ${count(gap, "day")}`;
  return gap > 0.75 ? "about one a day" : `${short(1 / gap)} a day`;
}

/** Where a moment falls between two others, from 0 to 100. */
export function positionIn(at: string, from: string, to: string): number {
  const start = Date.parse(from);
  const share = (Date.parse(at) - start) / (Date.parse(to) - start);
  return Number.isFinite(share) ? Math.min(100, Math.max(0, share * 100)) : 0;
}
