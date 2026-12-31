/*
 * A due date is a day on the calendar, written as 2027-01-31. It is never read as
 * a moment in time: that would show the day before to everyone west of Greenwich.
 * No React.
 */

export const DUE_DATE_MIN = "2000-01-01";
export const DUE_DATE_MAX = "2099-12-31";

/** The day it is where the reader is. */
export function today(now: Date = new Date()): string {
  const two = (value: number): string => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

/** Such as "Jan 31, 2027", or "" when it is not a day. */
export function formatDay(day: string, { withYear = true } = {}): string {
  const [year, month, date] = day.split("-").map(Number);
  if (!year || !month || !date) return "";
  return new Date(year, month - 1, date).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    ...(withYear && { year: "numeric" }),
  });
}

/** Behind us, today, or in the seven days after it. */
export function isDueSoon(dueDate: string, now: Date = new Date()): boolean {
  return dueDate <= today(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7));
}

export interface Due {
  label: string;
  urgency: "late" | "today" | "later";
}

/** What to say about the due date of work that is still open. */
export function describeDue(dueDate: string, now: string = today()): Due {
  // Written this way, days sort like text.
  if (dueDate === now) return { label: "Due today", urgency: "today" };
  const day = formatDay(dueDate, { withYear: dueDate.slice(0, 4) !== now.slice(0, 4) });
  return dueDate < now
    ? { label: `Overdue, ${day}`, urgency: "late" }
    : { label: `Due ${day}`, urgency: "later" };
}
