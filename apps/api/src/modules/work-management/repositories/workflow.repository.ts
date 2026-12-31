import type {
  CreateWorkflowInput,
  CreateWorkflowStateInput,
  CreateStateTransitionInput,
  StateTransition,
  Workflow,
  WorkflowState,
} from "../work-management.types.js";

/** Finished, but somebody still has to look at it or try it out. */
export const REVIEW_STATE = "In Review";

/** Nobody will do it any more. It counts neither as done nor as open. */
export const DROPPED_STATE = "Won't Do";

/** The moves into and out of that state that a workflow does not have yet. */
export function missingDropMoves(
  dropped: Pick<WorkflowState, "id">,
  states: readonly WorkflowState[],
  transitions: readonly Pick<StateTransition, "fromStateId" | "toStateId">[],
): { fromStateId: string; toStateId: string }[] {
  const open = states.filter(({ category }) => category !== "COMPLETED" && category !== "CANCELED");
  const initial = states.find(({ isInitial }) => isInitial);
  return [
    ...open.map(({ id }) => ({ fromStateId: id, toStateId: dropped.id })),
    ...(initial ? [{ fromStateId: dropped.id, toStateId: initial.id }] : []),
  ].filter(
    (move) =>
      !transitions.some(
        ({ fromStateId, toStateId }) =>
          fromStateId === move.fromStateId && toStateId === move.toStateId,
      ),
  );
}

export interface WorkflowRepository {
  createWorkflow(input: CreateWorkflowInput): Promise<Workflow>;
  findWorkflowById(workspaceId: string, workflowId: string): Promise<Workflow | null>;
  findDefaultWorkflow(workspaceId: string): Promise<Workflow | null>;
  findWorkflowsByWorkspace(workspaceId: string): Promise<Workflow[]>;
  updateWorkflow(workspaceId: string, workflowId: string, updates: Partial<Workflow>): Promise<Workflow | null>;

  createState(input: CreateWorkflowStateInput): Promise<WorkflowState>;
  findStateById(workflowId: string, stateId: string): Promise<WorkflowState | null>;
  findStatesByWorkflow(workflowId: string): Promise<WorkflowState[]>;
  findInitialState(workflowId: string): Promise<WorkflowState | null>;

  /**
   * Puts "In Review" between the first started state and the finished one. Does nothing
   * where there is a second started state already.
   */
  addReviewState(workflowId: string): Promise<void>;

  /**
   * The state for work nobody will do, made when it is first needed, with a way into it
   * from every open state and one back to the start.
   */
  ensureDroppedState(workflowId: string): Promise<WorkflowState>;

  createTransition(input: CreateStateTransitionInput): Promise<StateTransition>;
  findTransition(workflowId: string, fromStateId: string, toStateId: string): Promise<StateTransition | null>;
  findTransitionsByWorkflow(workflowId: string): Promise<StateTransition[]>;
}
