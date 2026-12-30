import type { CreateWorkItemInput, WorkItem } from "../work-management.types.js";

export interface WorkItemRepository {
  create(input: CreateWorkItemInput): Promise<WorkItem>;

  findById(
    workspaceId: string,
    workItemId: string,
  ): Promise<WorkItem | null>;

  /** The items with these keys ("CR-42"); keys that match nothing are skipped. */
  findByKeys(workspaceId: string, keys: string[]): Promise<WorkItem[]>;

  findByWorkspace(
    workspaceId: string,
    projectId?: string | undefined,
  ): Promise<WorkItem[]>;

  findByAssignee(workspaceId: string, userId: string): Promise<WorkItem[]>;

  findChildren(
    workspaceId: string,
    parentId: string,
  ): Promise<WorkItem[]>;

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
      Pick<WorkItem, "title" | "description" | "workflowStateId" | "type" | "parentId">
    >,
  ): Promise<WorkItem | null>;

  delete(
    workspaceId: string,
    workItemId: string,
  ): Promise<boolean>;
}
