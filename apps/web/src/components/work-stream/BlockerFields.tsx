import React, { useState } from "react";
import { X } from "lucide-react";

import { heatOf, isIdea } from "../../services/board";
import type { WorkItem, WorkflowState } from "../../types/api.types";
import { StateMark } from "../ui/StateMark";
import { ItemKey } from "../ui/WorkItemMarks";
import { Choice } from "./Choice";

interface BlockerFieldsProps {
  item: WorkItem;
  allItems: WorkItem[];
  states: readonly WorkflowState[];
  canEdit: boolean;
  onChange: (blockerId: string, isBlocked: boolean) => Promise<void>;
  onOpenItem: (item: WorkItem) => void;
}

/** What the item waits for, and what waits for it. Rows of the item's properties. */
export const BlockerFields: React.FC<BlockerFieldsProps> = ({
  item,
  allItems,
  states,
  canEdit,
  onChange,
  onOpenItem,
}) => {
  const [isSaving, setIsSaving] = useState(false);
  const stateOf = (other: WorkItem): WorkflowState | undefined =>
    states.find(({ id }) => id === other.workflowStateId);
  const blockers = (item.blockerIds ?? [])
    .map((id) => allItems.find((other) => other.id === id))
    .filter((blocker) => blocker !== undefined);
  const waiting = allItems.filter(({ blockerIds }) => blockerIds?.includes(item.id));
  // Finished work holds nobody up. The server refuses a longer circle and says why.
  const candidates = allItems.filter((other) => {
    const state = stateOf(other);
    return (
      other.id !== item.id &&
      !blockers.includes(other) &&
      !waiting.includes(other) &&
      !(state && ["cool", "dropped"].includes(heatOf(state)))
    );
  });

  const change = async (blockerId: string, isBlocked: boolean): Promise<void> => {
    setIsSaving(true);
    await onChange(blockerId, isBlocked);
    setIsSaving(false);
  };

  const row = (other: WorkItem, isRemovable: boolean): React.ReactNode => {
    const state = stateOf(other);
    return (
      <li key={other.id} className="flex items-center">
        <button
          type="button"
          onClick={() => onOpenItem(other)}
          title={`${other.title} (${isIdea(other) ? "Idea" : state?.name})`}
          className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-left transition-colors hover:bg-hover md:h-8"
        >
          {state && !isIdea(other) && <StateMark state={state} states={states} />}
          <ItemKey itemKey={other.key} />
          <span className="min-w-0 truncate">{other.title}</span>
          <span className="sr-only">{isIdea(other) ? "Idea" : state?.name}</span>
        </button>
        {isRemovable && (
          <button
            type="button"
            disabled={isSaving}
            onClick={() => void change(other.id, false)}
            aria-label={`Not blocked by ${other.key ?? other.title}`}
            title="Not blocked by this"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded text-ink-muted transition-colors hover:bg-hover hover:text-ink md:h-8 md:w-8"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </li>
    );
  };

  return (
    <>
      <dt className="self-start pt-2.5 md:pt-1.5">Blocked by</dt>
      <dd>
        {blockers.length > 0 && <ul>{blockers.map((blocker) => row(blocker, canEdit))}</ul>}
        {(canEdit || blockers.length === 0) && (
          <Choice
            label="Blocked by"
            value=""
            disabled={!canEdit || isSaving}
            className={blockers.length > 0 ? "text-ink-muted" : ""}
            onChange={(value) => value && void change(value, true)}
          >
            <option value="">{blockers.length > 0 ? "Add another" : "Nothing"}</option>
            {candidates.map((other) => (
              <option key={other.id} value={other.id}>
                {other.key} {other.title}
                {isIdea(other) && " (idea)"}
              </option>
            ))}
          </Choice>
        )}
      </dd>
      {waiting.length > 0 && (
        <>
          <dt className="self-start pt-2.5 md:pt-1.5">Blocks</dt>
          <dd>
            <ul>{waiting.map((other) => row(other, false))}</ul>
          </dd>
        </>
      )}
    </>
  );
};
