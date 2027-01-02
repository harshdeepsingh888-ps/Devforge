import React from "react";
import {
  ArrowDown,
  Blocks,
  Bug,
  CalendarClock,
  CheckCheck,
  ChevronsUp,
  Flame,
  Hourglass,
  Layers,
  ListStart,
  Minus,
  SquareCheck,
  type LucideIcon,
} from "lucide-react";

import { describeDue, type Due } from "../../services/due-date";
import { priorityLabel, typeLabel } from "../../services/labels";
import type { WorkItemPriority, WorkItemType } from "../../types/api.types";

/*
 * The small icons that say what kind of work an item is and how urgent it is.
 * Colour is never the only signal: each has an icon shape and a word. A plain
 * task stays grey, so a bug or something urgent is what stands out.
 */

const TYPE_MARKS: Record<WorkItemType, { icon: LucideIcon; tone: string }> = {
  BUG: { icon: Bug, tone: "text-danger" },
  TASK: { icon: SquareCheck, tone: "text-ink-muted" },
  FEATURE: { icon: Blocks, tone: "text-ink-muted" },
  EPIC: { icon: Layers, tone: "text-ink-muted" },
};

const PRIORITY_MARKS: Record<
  WorkItemPriority,
  { icon: LucideIcon; tone: string }
> = {
  LOW: { icon: ArrowDown, tone: "text-ink-muted" },
  MEDIUM: { icon: Minus, tone: "text-ink-muted" },
  HIGH: { icon: ChevronsUp, tone: "text-warn" },
  URGENT: { icon: Flame, tone: "text-danger" },
};

/* The words of a mark stand on the line of the text beside it, and the icon at their middle. */

/** Only the icon, where the name stands beside it. */
export const TypeIcon: React.FC<{ type: WorkItemType | undefined }> = ({ type }) => {
  const { icon: Icon, tone } = TYPE_MARKS[type ?? "TASK"] ?? TYPE_MARKS.TASK;
  return <Icon className={`h-3.5 w-3.5 shrink-0 self-center ${tone}`} strokeWidth={2} aria-hidden="true" />;
};

/** The type's icon and name: "Bug", "Feature". */
export const TypeMark: React.FC<{
  type: WorkItemType | undefined;
  className?: string;
}> = ({ type, className = "" }) => (
  <span
    className={`inline-flex items-baseline gap-1.5 text-xs font-medium text-ink-secondary ${className}`}
  >
    <TypeIcon type={type} />
    <span>{typeLabel(type)}</span>
  </span>
);

/** The priority's icon and name: "Urgent", "Low". */
export const PriorityMark: React.FC<{
  priority: WorkItemPriority | undefined;
  className?: string;
}> = ({ priority, className = "" }) => {
  const key = priority ?? "MEDIUM";
  const mark = PRIORITY_MARKS[key] ?? PRIORITY_MARKS.MEDIUM;
  const Icon = mark.icon;

  return (
    <span
      title={`${priorityLabel(key)} priority`}
      className={`inline-flex items-baseline gap-1 text-xs font-medium ${mark.tone} ${className}`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0 self-center" strokeWidth={2.25} aria-hidden="true" />
      <span>{priorityLabel(key)}</span>
    </span>
  );
};

const DUE_TONES: Record<Due["urgency"], string> = {
  late: "text-danger",
  today: "text-warn",
  later: "text-ink-muted",
};

/** When open work is due: "Due Jan 31", "Overdue, Jan 3". Finished work needs none. */
export const DueMark: React.FC<{
  dueDate: string | null | undefined;
  /** Beside the date itself: speaks up only when it is late or today. */
  isBrief?: boolean;
  className?: string;
}> = ({ dueDate, isBrief = false, className = "" }) => {
  if (!dueDate) return null;
  const { label, urgency } = describeDue(dueDate);
  if (isBrief && urgency === "later") return null;

  return (
    <span
      className={`inline-flex items-baseline gap-1 whitespace-nowrap text-xs font-medium ${DUE_TONES[urgency]} ${className}`}
    >
      <CalendarClock className="h-3.5 w-3.5 shrink-0 self-center" strokeWidth={2} aria-hidden="true" />
      <span>{isBrief && urgency === "late" ? "Overdue" : label}</span>
    </span>
  );
};

/** On work that somebody chose to be done before everything else. */
export const NextMark: React.FC<{ isNext: boolean | undefined }> = ({ isNext }) =>
  isNext ? (
    <span className="inline-flex items-baseline gap-1 whitespace-nowrap text-xs font-medium text-accent">
      <ListStart className="h-3.5 w-3.5 shrink-0 self-center" strokeWidth={2} aria-hidden="true" />
      <span>Do next</span>
    </span>
  ) : null;

/** An open epic or feature with nothing left to do in it. */
export const FinishedInsideMark: React.FC<{ isFinished: boolean }> = ({ isFinished }) =>
  isFinished ? (
    <span className="inline-flex items-baseline gap-1 whitespace-nowrap text-xs font-medium text-cool">
      <CheckCheck className="h-3.5 w-3.5 shrink-0 self-center" strokeWidth={2} aria-hidden="true" />
      <span>All in it done</span>
    </span>
  ) : null;

/** What open work still waits for: "Blocked by CR-3", or "CR-3 and 2 more". */
export const BlockedMark: React.FC<{ by: readonly string[] | undefined }> = ({ by = [] }) =>
  by.length === 0 ? null : (
    <span
      title={`Blocked by ${by.join(", ")}`}
      className="inline-flex items-baseline gap-1 whitespace-nowrap text-xs font-medium text-warn"
    >
      <Hourglass className="h-3.5 w-3.5 shrink-0 self-center" strokeWidth={2} aria-hidden="true" />
      <span>
        Blocked by {by[0]}
        {by.length > 1 && ` and ${by.length - 1} more`}
      </span>
    </span>
  );

/** What people call the item: "CR-42". One click selects it, ready to copy. */
export const ItemKey: React.FC<{
  itemKey: string | undefined;
  className?: string;
}> = ({ itemKey, className = "" }) =>
  itemKey ? (
    <span
      className={`select-all whitespace-nowrap text-xs font-medium tabular-nums text-ink-muted ${className}`}
    >
      {itemKey}
    </span>
  ) : null;
