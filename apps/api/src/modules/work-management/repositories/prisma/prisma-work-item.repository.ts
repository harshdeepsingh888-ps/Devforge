import type { PrismaClient } from "../../../../generated/prisma/client.js";
import { prisma } from "../../../../infrastructure/database/prisma.js";
import type {
  CreateWorkItemInput,
  WorkItem,
} from "../../work-management.types.js";
import { versionOfDescription } from "../../description-version.js";
import type { WorkItemRepository } from "../work-item.repository.js";

type WorkItemDatabaseClient = Pick<PrismaClient, "workItem">;

/** The item key starts with the project's key, so every read brings it along. */
const WITH_PROJECT_KEY = { project: { select: { key: true } } } as const;

/** The driver hands a day over as midnight UTC, and takes it back the same way. */
const dayOf = (date: Date): string => date.toISOString().slice(0, 10);
const fromDay = (day: string): Date => new Date(`${day}T00:00:00Z`);

function toWorkItemDomain(raw: any): WorkItem {
  return {
    id: raw.id,
    workspaceId: raw.workspaceId,
    projectId: raw.projectId,
    number: raw.number,
    key: `${raw.project.key}-${raw.number}`,
    type: raw.type,
    title: raw.title,
    description: raw.description ?? null,
    descriptionVersion: versionOfDescription(raw.description ?? null),
    parentId: raw.parentId ?? null,
    workflowId: raw.workflowId,
    workflowStateId: raw.workflowStateId,
    assigneeUserId: raw.assigneeUserId ?? null,
    teamId: raw.teamId ?? null,
    reporterUserId: raw.reporterUserId,
    priority: raw.priority,
    storyPoints: raw.storyPoints ?? null,
    dueDate: raw.dueDate ? dayOf(raw.dueDate) : null,
    ideaSince: raw.ideaSince ? raw.ideaSince.toISOString() : null,
    completedAt: raw.completedAt ? (raw.completedAt instanceof Date ? raw.completedAt.toISOString() : raw.completedAt) : null,
    createdAt: raw.createdAt instanceof Date ? raw.createdAt.toISOString() : raw.createdAt,
    updatedAt: raw.updatedAt instanceof Date ? raw.updatedAt.toISOString() : raw.updatedAt,
  } as WorkItem;
}

export class PrismaWorkItemRepository implements WorkItemRepository {
  constructor(
    private readonly database: WorkItemDatabaseClient = prisma,
  ) {}

  async create(input: CreateWorkItemInput): Promise<WorkItem> {
    const item = await this.database.workItem.create({
      data: {
        workspaceId: input.workspaceId,
        projectId: input.projectId,
        number: input.number,
        type: input.type,
        title: input.title.trim(),
        description: input.description ?? null,
        parentId: input.parentId ?? null,
        workflowId: input.workflowId,
        workflowStateId: input.workflowStateId ?? "",
        assigneeUserId: input.assigneeUserId ?? null,
        teamId: input.teamId ?? null,
        reporterUserId: input.reporterUserId,
        priority: input.priority ?? "MEDIUM",
        storyPoints: input.storyPoints ?? null,
        dueDate: input.dueDate ? fromDay(input.dueDate) : null,
        ideaSince: input.ideaSince ?? null,
      },
      include: WITH_PROJECT_KEY,
    });

    return toWorkItemDomain(item);
  }

  async findById(
    workspaceId: string,
    workItemId: string,
  ): Promise<WorkItem | null> {
    const item = await this.database.workItem.findFirst({
      where: { id: workItemId, workspaceId },
      include: WITH_PROJECT_KEY,
    });
    return item ? toWorkItemDomain(item) : null;
  }

  async findByKeys(workspaceId: string, keys: string[]): Promise<WorkItem[]> {
    if (keys.length === 0) return [];

    const wanted = new Set(keys);
    const parts = keys.map((key) => {
      const dash = key.lastIndexOf("-");
      return { projectKey: key.slice(0, dash), number: Number(key.slice(dash + 1)) };
    });

    // Every project and number that was named, in one query. That can also match
    // pairs nobody named (CR-1 and DEV-2 also find CR-2), which are dropped here.
    const items = await this.database.workItem.findMany({
      where: {
        workspaceId,
        number: { in: [...new Set(parts.map((part) => part.number))] },
        project: {
          key: { in: [...new Set(parts.map((part) => part.projectKey))] },
        },
      },
      include: WITH_PROJECT_KEY,
    });

    return items
      .map((item) => toWorkItemDomain(item))
      .filter((item) => wanted.has(item.key));
  }

  async findByWorkspace(
    workspaceId: string,
    projectId?: string | undefined,
  ): Promise<WorkItem[]> {
    const items = await this.database.workItem.findMany({
      where: {
        workspaceId,
        ...(projectId && { projectId }),
      },
      include: WITH_PROJECT_KEY,
    });
    return items.map(toWorkItemDomain);
  }

  async findByAssignee(workspaceId: string, userId: string): Promise<WorkItem[]> {
    const items = await this.database.workItem.findMany({
      where: { workspaceId, assigneeUserId: userId },
      include: WITH_PROJECT_KEY,
    });
    return items.map(toWorkItemDomain);
  }

  async findChildren(
    workspaceId: string,
    parentId: string,
  ): Promise<WorkItem[]> {
    const items = await this.database.workItem.findMany({
      where: { workspaceId, parentId },
      include: WITH_PROJECT_KEY,
    });
    return items.map(toWorkItemDomain);
  }

  async findAncestors(
    workspaceId: string,
    workItemId: string,
  ): Promise<WorkItem[]> {
    const ancestors: WorkItem[] = [];
    let currentId: string | null = workItemId;
    const visited = new Set<string>();

    while (currentId) {
      if (visited.has(currentId)) break;
      visited.add(currentId);

      const current = await this.findById(workspaceId, currentId);
      if (!current || !current.parentId) break;

      const parent = await this.findById(workspaceId, current.parentId);
      if (!parent) break;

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
      Pick<WorkItem, "title" | "description" | "workflowStateId" | "type" | "parentId">
    > = {},
  ): Promise<WorkItem | null> {
    const existing = await this.findById(workspaceId, workItemId);
    if (!existing) return null;

    const data: Record<string, any> = {};
    if (updates.title !== undefined) data.title = updates.title;
    if (updates.type !== undefined) data.type = updates.type;
    if (updates.description !== undefined) data.description = updates.description;
    if (updates.priority !== undefined) data.priority = updates.priority;
    if (updates.storyPoints !== undefined) data.storyPoints = updates.storyPoints;
    if (updates.dueDate !== undefined)
      data.dueDate = updates.dueDate ? fromDay(updates.dueDate) : null;
    if (updates.assigneeUserId !== undefined) data.assigneeUserId = updates.assigneeUserId;
    if (updates.teamId !== undefined) data.teamId = updates.teamId;
    if (updates.parentId !== undefined) data.parentId = updates.parentId;
    if (updates.workflowStateId !== undefined) data.workflowStateId = updates.workflowStateId;
    if (updates.ideaSince !== undefined)
      data.ideaSince = updates.ideaSince ? new Date(updates.ideaSince) : null;
    if (updates.completedAt !== undefined)
      data.completedAt = updates.completedAt ? new Date(updates.completedAt) : null;

    try {
      const updated = await this.database.workItem.update({
        where: {
          id: workItemId,
          ...(onlyIf.title !== undefined && { title: onlyIf.title }),
          ...(onlyIf.description !== undefined && {
            description: onlyIf.description,
          }),
          ...(onlyIf.workflowStateId !== undefined && {
            workflowStateId: onlyIf.workflowStateId,
          }),
          ...(onlyIf.type !== undefined && { type: onlyIf.type }),
          ...(onlyIf.parentId !== undefined && { parentId: onlyIf.parentId }),
        },
        data,
        include: WITH_PROJECT_KEY,
      });

      return toWorkItemDomain(updated);
    } catch (error) {
      // Nothing matched: changed or deleted since it was read.
      if ((error as { code?: string }).code === "P2025") return null;
      throw error;
    }
  }

  async delete(workspaceId: string, workItemId: string): Promise<boolean> {
    const existing = await this.findById(workspaceId, workItemId);
    if (!existing) return false;

    await this.database.workItem.delete({
      where: { id: workItemId },
    });
    return true;
  }
}
