import React from "react";
import {
  ArrowDown,
  Bug,
  ChevronsUp,
  Flame,
  Layers,
  Minus,
  Sparkles,
  SquareCheck,
  type LucideIcon,
} from "lucide-react";

import { priorityLabel, typeLabel } from "../../services/labels";
import type { WorkItemPriority, WorkItemType } from "../../types/api.types";

/*
 * The small icons that say what kind of work an item is and how urgent it is.
 * Colour is never the only signal: each has an icon shape and a word.
 */

const TYPE_MARKS: Record<WorkItemType, { icon: LucideIcon; tone: string }> = {
  BUG: { icon: Bug, tone: "text-[#B8553F] dark:text-[#E58C77]" },
  TASK: { icon: SquareCheck, tone: "text-[#4B7A9A] dark:text-[#86B4D2]" },
  FEATURE: { icon: Sparkles, tone: "text-accent" },
  EPIC: { icon: Layers, tone: "text-[#A07F45] dark:text-[#D4B27A]" },
};

const PRIORITY_MARKS: Record<
  WorkItemPriority,
  { icon: LucideIcon; tone: string }
> = {
  LOW: { icon: ArrowDown, tone: "text-ink-muted" },
  MEDIUM: { icon: Minus, tone: "text-ink-muted" },
  HIGH: { icon: ChevronsUp, tone: "text-amber-700 dark:text-amber-400" },
  URGENT: { icon: Flame, tone: "text-rose-600 dark:text-rose-400" },
};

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

/** The type's icon and name: "Bug", "Feature". */
export const TypeMark: React.FC<{
  type: WorkItemType | undefined;
  className?: string;
}> = ({ type, className = "" }) => {
  const mark = TYPE_MARKS[type ?? "TASK"] ?? TYPE_MARKS.TASK;
  const Icon = mark.icon;

  return (
    <span
      className={`inline-flex items-center gap-1.5 text-xs font-medium text-ink-secondary ${className}`}
    >
      <Icon className={`h-3.5 w-3.5 ${mark.tone}`} strokeWidth={2} aria-hidden="true" />
      <span>{typeLabel(type)}</span>
    </span>
  );
};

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
      className={`inline-flex items-center gap-1 text-xs font-medium ${mark.tone} ${className}`}
    >
      <Icon className="h-3.5 w-3.5" strokeWidth={2.25} aria-hidden="true" />
      <span>{priorityLabel(key)}</span>
    </span>
  );
};
