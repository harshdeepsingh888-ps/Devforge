import type { StateTransition, WorkflowState } from "./work-management.types.js";

/**
 * The shortest way to a state that fits through moves the workflow allows, for example
 * Backlog, In Progress, Done. Never leads through Won't Do. Empty when there is none.
 */
export function findStatePath(
  from: WorkflowState,
  isTarget: (state: WorkflowState) => boolean,
  states: readonly WorkflowState[],
  transitions: readonly Pick<StateTransition, "fromStateId" | "toStateId">[],
): WorkflowState[] {
  const inOrder = [...states].sort((a, b) => a.position - b.position);
  const seen = new Set([from.id]);
  const paths: WorkflowState[][] = [[from]];

  for (const path of paths) {
    const last = path.at(-1)!;
    for (const state of inOrder) {
      if (seen.has(state.id) || state.category === "CANCELED") continue;
      const isAllowed = transitions.some(
        ({ fromStateId, toStateId }) => fromStateId === last.id && toStateId === state.id,
      );
      if (!isAllowed) continue;
      if (isTarget(state)) return [...path.slice(1), state];
      seen.add(state.id);
      paths.push([...path, state]);
    }
  }
  return [];
}
