import { hasMinimumRole, type WorkspaceRole } from "../../workspaces/workspace.types.js";
import { WorkspacePermissionDeniedError } from "../../workspaces/workspace.errors.js";
import type { ChangedVia } from "../history-details.js";
import type { WorkItemRepository } from "../repositories/work-item.repository.js";
import type { WorkflowRepository } from "../repositories/workflow.repository.js";
import { findStatePath } from "../state-path.js";
import {
  AssigneeCannotEditError,
  AssigneeChangedError,
  InvalidStateTransitionError,
  WorkItemAlreadyDoneError,
  WorkItemNotFoundError,
  WorkItemTenantMismatchError,
  WorkflowStateNotFoundError,
} from "../work-management.errors.js";
import type {
  StateTransition,
  WorkItem,
  WorkItemPriority,
  WorkflowState,
} from "../work-management.types.js";
import type { WorkItemService } from "./work-item.service.js";

/** Changed side by side. More would keep other people waiting for the database. */
const AT_ONCE = 5;

/** One of these. */
export type ItemsChange =
  | { targetStateId: string }
  | { drop: { reason?: string } }
  | { priority: WorkItemPriority }
  | { assigneeUserId: string | null }
  | { dueDate: string | null };

export interface ChangeItemsParams {
  workspaceId: string;
  projectId: string;
  itemIds: readonly string[];
  change: ItemsChange;
  /**
   * Who had each item where the choice was made, by its id. An item somebody else has by
   * now is refused instead of taken from them unseen.
   */
  seenAssignees?: Readonly<Record<string, string | null>> | undefined;
  actorUserId: string;
  role: WorkspaceRole;
  via?: ChangedVia | undefined;
  /** Set when an assistant writes the reason for Won't Do in this person's name. */
  byAssistant?: boolean;
  assistantName?: string | null;
}

export interface ChangedItems {
  /** As they are now. */
  changed: WorkItem[];
  /** Were like that already. */
  unchangedCount: number;
  refused: { itemId: string; reason: string }[];
}

type ReadWorkflow = (workflowId: string) => Promise<[WorkflowState[], StateTransition[]]>;

/** Why one item stays as it is, for people to read. */
class Refusal extends Error {}

/**
 * Changes several items of a project as if somebody went through them one by one: every
 * item keeps its own rules and its own history, and one that is refused stops no other.
 */
export class ItemsChanger {
  constructor(
    private readonly workItems: Pick<
      WorkItemService,
      "transitionState" | "dropItem" | "updateWorkItem"
    >,
    private readonly items: Pick<WorkItemRepository, "findByIds">,
    private readonly workflows: Pick<
      WorkflowRepository,
      "findStatesByWorkflow" | "findTransitionsByWorkflow"
    >,
  ) {}

  async change(params: ChangeItemsParams): Promise<ChangedItems> {
    const workflowOf = this.readOnce();
    const ids = [...new Set(params.itemIds)];
    const found = new Map(
      (await this.items.findByIds(params.workspaceId, ids))
        .filter(({ projectId }) => projectId === params.projectId)
        .map((item) => [item.id, item]),
    );
    const result: ChangedItems = { changed: [], unchangedCount: 0, refused: [] };

    const changeOne = async (itemId: string): Promise<void> => {
      const item = found.get(itemId);
      try {
        if (!item) throw new WorkItemNotFoundError();
        const changed = await this.changeItem(item, params, workflowOf);
        if (changed) result.changed.push(changed);
        else result.unchangedCount += 1;
      } catch (error) {
        const reason = reasonOf(error, item);
        if (reason === null) throw error;
        result.refused.push({ itemId, reason });
      }
    };
    for (let at = 0; at < ids.length; at += AT_ONCE) {
      await Promise.all(ids.slice(at, at + AT_ONCE).map(changeOne));
    }
    return result;
  }

  /** The items mostly share one workflow, and reading it for each would take long. */
  private readOnce(): ReadWorkflow {
    const read = new Map<string, ReturnType<ReadWorkflow>>();
    return (workflowId) => {
      const known = read.get(workflowId);
      if (known) return known;
      const reading = Promise.all([
        this.workflows.findStatesByWorkflow(workflowId),
        this.workflows.findTransitionsByWorkflow(workflowId),
      ]);
      read.set(workflowId, reading);
      return reading;
    };
  }

  /** The item as it is now, or null when there was nothing to change. */
  private async changeItem(
    item: WorkItem,
    params: ChangeItemsParams,
    workflowOf: ReadWorkflow,
  ): Promise<WorkItem | null> {
    const { change, workspaceId, actorUserId, via } = params;
    const target = { workspaceId, workItemId: item.id, actorUserId, via };

    if ("targetStateId" in change) {
      return this.move(item, change.targetStateId, params, workflowOf);
    }
    if ("drop" in change) {
      const { byAssistant, assistantName } = params;
      const dropped = await this.workItems.dropItem({
        ...target,
        reason: change.drop.reason,
        ...(byAssistant !== undefined && { byAssistant }),
        ...(assistantName !== undefined && { assistantName }),
      });
      return dropped.workflowStateId === item.workflowStateId ? null : dropped;
    }
    const isSame = Object.entries(change).every(
      ([field, value]) => (item[field as keyof WorkItem] ?? null) === value,
    );
    if (isSame) return null;
    return this.workItems.updateWorkItem({
      ...target,
      ...change,
      seen: { assigneeUserId: params.seenAssignees?.[item.id] },
    });
  }

  private async move(
    item: WorkItem,
    targetStateId: string,
    { workspaceId, actorUserId, role, via }: ChangeItemsParams,
    workflowOf: ReadWorkflow,
  ): Promise<WorkItem | null> {
    const step = { workspaceId, workItemId: item.id, actorUserId, via };
    if (item.workflowStateId === targetStateId) {
      return item.ideaSince ? this.workItems.transitionState({ ...step, targetStateId }) : null;
    }

    const [states, transitions] = await workflowOf(item.workflowId);
    const now = states.find(({ id }) => id === item.workflowStateId);
    const target = states.find(({ id }) => id === targetStateId);
    if (!now || !target) throw new WorkflowStateNotFoundError();
    if (target.category === "CANCELED") return this.workItems.dropItem(step);
    const path = findStatePath(
      now,
      ({ id }) => id === targetStateId,
      states,
      transitions.filter(({ requiredRole }) => !requiredRole || hasMinimumRole(role, requiredRole)),
    );
    if (path.length === 0) {
      throw new Refusal(`${item.key} cannot go from ${now.name} to ${target.name}.`);
    }

    let moved = item;
    for (const { id } of path) {
      moved = await this.workItems.transitionState({
        ...step,
        fromStateId: moved.workflowStateId,
        targetStateId: id,
      });
    }
    return moved;
  }
}

/** Null for anything that is not about this one item, such as a database that is gone. */
function reasonOf(error: unknown, item: WorkItem | undefined): string | null {
  if (
    error instanceof Refusal ||
    error instanceof WorkItemAlreadyDoneError ||
    error instanceof AssigneeChangedError
  ) {
    return error.message;
  }
  if (error instanceof WorkItemNotFoundError) {
    return `${item?.key ?? "One item"} is not in this project any more.`;
  }
  if (!item) return null;
  if (error instanceof InvalidStateTransitionError) {
    return `${item.key} was moved by somebody else a moment ago.`;
  }
  if (error instanceof WorkflowStateNotFoundError) {
    return `${item.key} has no such state in its workflow.`;
  }
  if (
    error instanceof AssigneeCannotEditError ||
    error instanceof WorkItemTenantMismatchError ||
    error instanceof WorkspacePermissionDeniedError
  ) {
    return `${item.key}: ${error.message}`;
  }
  return null;
}
