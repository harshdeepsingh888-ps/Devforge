import { randomUUID } from "node:crypto";

import type {
  CreateWorkItemInput,
  WorkItem,
} from "../../work-management.types.js";
import { versionOfDescription } from "../../description-version.js";
import { isNewBlocker, type BlockerPair } from "../../blockers.js";
import type { MoveToProject, ProjectTie, WorkItemRepository } from "../work-item.repository.js";

export class InMemoryWorkItemRepository implements WorkItemRepository {
  private readonly workItems = new Map<string, WorkItem>();
  private readonly idsByFormerKey = new Map<string, string>();

  async create(input: CreateWorkItemInput): Promise<WorkItem> {
    const timestamp = new Date().toISOString();

    const base = {
      id: randomUUID(),
      workspaceId: input.workspaceId,
      projectId: input.projectId,
      number: input.number,
      key: `${input.projectKey}-${input.number}`,
      type: input.type,
      title: input.title.trim(),
      description: input.description ?? null,
      descriptionVersion: versionOfDescription(input.description ?? null),
      parentId: input.parentId ?? null,
      blockerIds: [],
      workflowId: input.workflowId,
      workflowStateId: input.workflowStateId ?? "",
      assigneeUserId: input.assigneeUserId ?? null,
      teamId: input.teamId ?? null,
      reporterUserId: input.reporterUserId,
      priority: input.priority ?? "MEDIUM",
      storyPoints: input.storyPoints ?? null,
      dueDate: input.dueDate ?? null,
      ideaSince: input.ideaSince ?? null,
      nextSince: null,
      completedAt: input.completedAt ?? null,
      createdAt: timestamp,
      updatedAt: timestamp,
    };

    const workItem = base as WorkItem;
    this.workItems.set(workItem.id, workItem);
    return workItem;
  }

  async findById(
    workspaceId: string,
    workItemId: string,
  ): Promise<WorkItem | null> {
    const item = this.workItems.get(workItemId);
    if (!item || item.workspaceId !== workspaceId) {
      return null;
    }
    return item;
  }

  async findByKeys(workspaceId: string, keys: string[]): Promise<Map<string, WorkItem>> {
    const items = await this.findByWorkspace(workspaceId);
    return new Map(
      keys.flatMap((key) => {
        const id = this.idsByFormerKey.get(`${workspaceId} ${key}`);
        const item = items.find((one) => one.key === key || one.id === id);
        return item ? [[key, item] as const] : [];
      }),
    );
  }

  /** Releases, documents and other workflows are not known here. */
  async findTiesToProject(workspaceId: string, workItemId: string): Promise<ProjectTie[]> {
    const item = await this.findById(workspaceId, workItemId);
    if (!item) return [];
    const [children, waiting] = await Promise.all([
      this.findChildren(workspaceId, workItemId),
      this.findBlockedBy(workspaceId, workItemId),
    ]);
    const ties: [ProjectTie, boolean][] = [
      ["parent", item.parentId !== null],
      ["children", children.length > 0],
      ["blockers", item.blockerIds.length + waiting.length > 0],
    ];
    return ties.filter(([, isTied]) => isTied).map(([tie]) => tie);
  }

  async moveToProject({ workspaceId, workItemId, fromProjectId, to }: MoveToProject): Promise<WorkItem | null> {
    const item = await this.findById(workspaceId, workItemId);
    if (item?.projectId !== fromProjectId) return null;
    if ((await this.findTiesToProject(workspaceId, workItemId)).length > 0) return null;
    this.idsByFormerKey.set(`${workspaceId} ${item.key}`, item.id);
    const moved: WorkItem = {
      ...item,
      projectId: to.projectId,
      number: to.number,
      key: `${to.projectKey}-${to.number}`,
      updatedAt: new Date().toISOString(),
    };
    this.workItems.set(moved.id, moved);
    return moved;
  }

  async findByWorkspace(
    workspaceId: string,
    projectId?: string | undefined,
  ): Promise<WorkItem[]> {
    const results: WorkItem[] = [];
    for (const item of this.workItems.values()) {
      if (item.workspaceId === workspaceId) {
        if (!projectId || item.projectId === projectId) {
          results.push(item);
        }
      }
    }
    return results;
  }

  async findByAssignee(workspaceId: string, userId: string): Promise<WorkItem[]> {
    return [...this.workItems.values()].filter(
      (item) => item.workspaceId === workspaceId && item.assigneeUserId === userId,
    );
  }

  async findByIds(workspaceId: string, workItemIds: readonly string[]): Promise<WorkItem[]> {
    return (await this.findByWorkspace(workspaceId)).filter(({ id }) => workItemIds.includes(id));
  }

  async findBlockedBy(workspaceId: string, blockerId: string): Promise<WorkItem[]> {
    return (await this.findByWorkspace(workspaceId)).filter(({ blockerIds }) =>
      blockerIds.includes(blockerId),
    );
  }

  async addBlocker({
    workItemId,
    blockerId,
  }: BlockerPair & { workspaceId: string; projectId: string }): Promise<boolean> {
    const pairs = [...this.workItems.values()].flatMap(({ id, blockerIds }) =>
      blockerIds.map((blocker) => ({ workItemId: id, blockerId: blocker })),
    );
    if (!isNewBlocker(pairs, { workItemId, blockerId })) return false;
    const item = this.workItems.get(workItemId);
    if (!item) return false;
    item.blockerIds.push(blockerId);
    item.updatedAt = new Date().toISOString();
    return true;
  }

  async removeBlocker({
    workItemId,
    blockerId,
  }: BlockerPair & { workspaceId: string }): Promise<boolean> {
    const item = this.workItems.get(workItemId);
    if (!item?.blockerIds.includes(blockerId)) return false;
    item.blockerIds = item.blockerIds.filter((id) => id !== blockerId);
    item.updatedAt = new Date().toISOString();
    return true;
  }

  async findChildren(
    workspaceId: string,
    parentId: string,
  ): Promise<WorkItem[]> {
    const results: WorkItem[] = [];
    for (const item of this.workItems.values()) {
      if (item.workspaceId === workspaceId && item.parentId === parentId) {
        results.push(item);
      }
    }
    return results;
  }

  async findAncestors(
    workspaceId: string,
    workItemId: string,
  ): Promise<WorkItem[]> {
    const ancestors: WorkItem[] = [];
    let currentId: string | null = workItemId;

    const visited = new Set<string>();

    while (currentId) {
      if (visited.has(currentId)) {
        break; // Guard against existing cycles in store
      }
      visited.add(currentId);

      const currentItem = await this.findById(workspaceId, currentId);
      if (!currentItem || !currentItem.parentId) {
        break;
      }

      const parent = await this.findById(workspaceId, currentItem.parentId);
      if (!parent) {
        break;
      }

      ancestors.push(parent);
      currentId = parent.id;
    }

    return ancestors;
  }

  async update(
    workspaceId: string,
    workItemId: string,
    updates: Partial<WorkItem>,
    onlyIf: Partial<
      Pick<
        WorkItem,
        "title" | "description" | "workflowStateId" | "type" | "parentId" | "assigneeUserId"
      >
    > = {},
  ): Promise<WorkItem | null> {
    const existing = await this.findById(workspaceId, workItemId);
    if (
      !existing ||
      (onlyIf.title !== undefined && onlyIf.title !== existing.title) ||
      (onlyIf.description !== undefined &&
        onlyIf.description !== existing.description) ||
      (onlyIf.workflowStateId !== undefined &&
        onlyIf.workflowStateId !== existing.workflowStateId) ||
      (onlyIf.type !== undefined && onlyIf.type !== existing.type) ||
      (onlyIf.parentId !== undefined && onlyIf.parentId !== existing.parentId) ||
      (onlyIf.assigneeUserId !== undefined &&
        onlyIf.assigneeUserId !== existing.assigneeUserId)
    ) {
      return null;
    }

    const updated = {
      ...existing,
      ...updates,
      descriptionVersion: versionOfDescription(
        updates.description === undefined
          ? existing.description
          : updates.description,
      ),
      number: existing.number,
      key: existing.key,
      updatedAt: new Date().toISOString(),
    } as WorkItem;

    this.workItems.set(workItemId, updated);
    return updated;
  }

  async delete(workspaceId: string, workItemId: string): Promise<boolean> {
    const existing = await this.findById(workspaceId, workItemId);
    if (!existing) {
      return false;
    }
    for (const item of this.workItems.values()) {
      if (item.workspaceId === workspaceId && item.parentId === workItemId) {
        item.parentId = null;
      }
      item.blockerIds = item.blockerIds.filter((id) => id !== workItemId);
    }
    return this.workItems.delete(workItemId);
  }
}
