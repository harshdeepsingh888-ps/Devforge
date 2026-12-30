/* When somebody was last on a page, so that it can say what is new. No React. */

export interface Visits {
  /** The end of the visit before this one. Null on the first. */
  before: string | null;
  /** The last time the page was opened. */
  last: string;
}

/** Coming back sooner is still the same visit: a reload must not hide what was new. */
const NEW_VISIT_AFTER_MS = 4 * 60 * 60 * 1000;

export function nextVisit(known: Visits | null, now: Date): Visits {
  const last = now.toISOString();
  if (!known) return { before: null, last };
  const isNew = now.getTime() - Date.parse(known.last) > NEW_VISIT_AFTER_MS;
  return { before: isNew ? known.last : known.before, last };
}

const isTime = (value: unknown): value is string =>
  typeof value === "string" && !Number.isNaN(Date.parse(value));

/** Notes this visit in this browser and tells when the one before it was. */
export function recordVisit(key: string, now: Date = new Date()): string | null {
  try {
    const { before, last } = (JSON.parse(localStorage.getItem(key) ?? "null") ?? {}) as Partial<Visits>;
    const known = isTime(last) ? { before: isTime(before) ? before : null, last } : null;
    const visit = nextVisit(known, now);
    localStorage.setItem(key, JSON.stringify(visit));
    return visit.before;
  } catch {
    // Without storage every visit is the first.
    return null;
  }
}
