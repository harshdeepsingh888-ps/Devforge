import React, { useId } from "react";

import { heatLevel, heatOf, type Heat } from "../../services/board";
import type { WorkflowState } from "../../types/api.types";

export const HEAT_TEXT: Record<Heat, string> = {
  cold: "text-ink-muted",
  hot: "text-accent",
  cool: "text-cool",
  dropped: "text-ink-muted",
};

const BILLET = "M4 1H15V6L12 9H1V4Z";

/**
 * A billet of metal: an outline while it is cold, filling with heat while it
 * is worked, solid steel when it is done, struck through when it is dropped.
 * The shape alone tells the states apart. Always next to the state's name.
 */
export const StateMark: React.FC<{
  state: WorkflowState;
  states: readonly WorkflowState[];
  className?: string;
}> = ({ state, states, className = "" }) => {
  const clipId = useId();
  const heat = heatOf(state);
  const level = heatLevel(state, states);

  return (
    <svg
      viewBox="0 0 16 10"
      aria-hidden="true"
      className={`h-2.5 w-4 shrink-0 ${HEAT_TEXT[heat]} ${className}`}
    >
      <clipPath id={clipId}>
        <rect width={16 * level} height="10" />
      </clipPath>
      <path d={BILLET} fill="currentColor" clipPath={`url(#${clipId})`} />
      <path d={BILLET} fill="none" stroke="currentColor" strokeWidth="1.3" />
      {heat === "dropped" && (
        <path d="M3 9L13 1" stroke="currentColor" strokeWidth="1.3" />
      )}
    </svg>
  );
};
