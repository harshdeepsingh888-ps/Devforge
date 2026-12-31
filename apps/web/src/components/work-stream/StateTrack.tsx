import React from "react";

import { heatOf, type Heat } from "../../services/board";
import type { WorkflowState } from "../../types/api.types";
import { StateMark } from "../ui/StateMark";

const EDGE: Record<Heat, string> = {
  cold: "border-t-line-strong",
  hot: "border-t-accent",
  cool: "border-t-cool",
  dropped: "border-t-line-strong",
};

/**
 * The workflow as a track, with the item on it. The states it can go to next
 * are buttons; the others are only there to show the way.
 */
export const StateTrack: React.FC<{
  states: readonly WorkflowState[];
  currentId: string | undefined;
  targets: readonly WorkflowState[];
  onMove: (target: WorkflowState) => void;
}> = ({ states, currentId, targets, onMove }) => {
  // Four beside each other need every pixel of the panel, and two rows of two on a phone.
  const current = states.find(({ id }) => id === currentId);
  const isDropped = current !== undefined && heatOf(current) === "dropped";
  // Deciding against it is no step on the way, so it only shows where it happened.
  const shown = states.filter((state) => heatOf(state) !== "dropped" || state.id === currentId);
  const isTight = shown.length === 4;
  const currentIndex = isDropped ? -1 : shown.findIndex(({ id }) => id === currentId);

  return (
    <ol
      aria-label="Status"
      className={`grid gap-1 ${
        isTight
          ? "grid-cols-2 sm:grid-cols-4"
          : "[grid-template-columns:repeat(auto-fit,minmax(104px,1fr))]"
      }`}
    >
      {shown.map((state, index) => {
        const isCurrent = state.id === currentId;
        const canMove = targets.some(({ id }) => id === state.id);
        const edge = index <= currentIndex ? EDGE[heatOf(state)] : "border-t-line";
        const content = (
          <>
            <StateMark state={state} states={states} />
            <span className="truncate">{state.name}</span>
          </>
        );
        const shape = `flex h-11 w-full items-center gap-1.5 rounded-b-md border-t-2 px-1.5 text-left text-[13px] md:h-10 ${
          isTight ? "" : "sm:gap-2 sm:px-2 sm:text-sm"
        } ${edge}`;

        return (
          <li key={state.id}>
            {canMove ? (
              <button
                type="button"
                onClick={() => onMove(state)}
                title={`Move to ${state.name}`}
                aria-label={`Move to ${state.name}`}
                className={`${shape} text-ink transition-colors hover:bg-hover`}
              >
                {content}
              </button>
            ) : (
              <span
                aria-current={isCurrent ? "step" : undefined}
                className={`${shape} ${isCurrent ? "bg-subtle font-semibold text-ink" : "text-ink-muted"}`}
              >
                {content}
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
};
