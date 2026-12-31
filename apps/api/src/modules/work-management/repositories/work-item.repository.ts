import type { BlockerPair } from "../blockers.js";
import type { CreateWorkItemInput, WorkItem } from "../work-management.types.js";

/** What refers to an item and only works inside one project. */
export type ProjectTie = "parent" | "children" | "blockers" | "release" | "document" | "workflow";

export interface MoveToProject {
  workspaceId: string;
  workItemId: string;
  fromProjectId: string;
  /** The number was given out by the project it goes to. */
  to: { projectId: string; projectKey: string; number: number };
}

export interface WorkItemRepository {
  create(input: CreateWorkItemInput): Promise<WorkItem>;

  findById(
    workspaceId: string,
    workItemId: string,
  ): Promise<WorkItem | null>;

  /** Those of these items that exist, in no order. */
  findByIds(workspaceId: string, workItemIds: readonly string[]): Promise<WorkItem[]>;

  /**
   * The items these keys ("CR-42") stand for, by the key that was asked for. An item that
   * moved to another project is found by its former keys too, so its own key can be another
   * one. Keys that match nothing are left out.
   */
  findByKeys(workspaceId: string, keys: string[]): Promise<Map<string, WorkItem>>;

  /** What keeps an item from going to that project, all of it. */
  findTiesToProject(workspaceId: string, workItemId: string, toProjectId: string): Promise<ProjectTie[]>;

  /**
   * Null when it is not in that project any more, or when something ties it there by now.
   * The check and the change are one step. Its key so far goes on finding it.
   */
  moveToProject(move: MoveToProject): Promise<WorkItem | null>;

  findByWorkspace(
    workspaceId: string,
    projectId?: string | undefined,
  ): Promise<WorkItem[]>;

  findByAssignee(workspaceId: string, userId: string): Promise<WorkItem[]>;

  findChildren(
    workspaceId: string,
    parentId: string,
  ): Promise<WorkItem[]>;

  /** The items that wait for this one. */
  findBlockedBy(workspaceId: string, blockerId: string): Promise<WorkItem[]>;

  /**
   * Answers whether that is new. Throws when the two cannot wait like this. The check
   * and the change are one step, so two people cannot make items wait for each other.
   */
  addBlocker(pair: BlockerPair & { workspaceId: string; projectId: string }): Promise<boolean>;

  /** Answers whether there was such a pair. */
  removeBlocker(pair: BlockerPair & { workspaceId: string }): Promise<boolean>;

  findAncestors(
    workspaceId: string,
    workItemId: string,
  ): Promise<WorkItem[]>;

  /**
   * Null when there is no such item, or when `onlyIf` no longer holds. The check
   * and the change are one step, so of two saves at once only one goes through.
   */
  update(
    workspaceId: string,
    workItemId: string,
    updates: Partial<WorkItem>,
    onlyIf?: Partial<
      Pick<
        WorkItem,
        "title" | "description" | "workflowStateId" | "type" | "parentId" | "assigneeUserId"
      >
    >,
  ): Promise<WorkItem | null>;

  delete(
    workspaceId: string,
    workItemId: string,
  ): Promise<boolean>;
}
