import type { Prisma, PrismaClient } from "../../../../generated/prisma/client.js";
import { prisma } from "../../../../infrastructure/database/prisma.js";
import type {
  CreateWorkItemInput,
  WorkItem,
} from "../../work-management.types.js";
import { versionOfDescription } from "../../description-version.js";
import { isNewBlocker, type BlockerPair } from "../../blockers.js";
import { WorkItemNotFoundError } from "../../work-management.errors.js";
import type { MoveToProject, ProjectTie, WorkItemRepository } from "../work-item.repository.js";

type WorkItemDatabaseClient = Pick<
  PrismaClient,
  "workItem" | "workItemBlocker" | "workItemFormerKey" | "$transaction"
>;

/** The item key starts with the project's key, so every read brings it along. */
const WITH_KEY_AND_BLOCKERS = {
  project: { select: { key: true } },
  blockers: { select: { blockerId: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
} as const satisfies Prisma.WorkItemInclude;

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
    blockerIds: raw.blockers.map(({ blockerId }: { blockerId: string }) => blockerId),
    workflowId: raw.workflowId,
    workflowStateId: raw.workflowStateId,
    assigneeUserId: raw.assigneeUserId ?? null,
    teamId: raw.teamId ?? null,
    reporterUserId: raw.reporterUserId,
    priority: raw.priority,
    storyPoints: raw.storyPoints ?? null,
    dueDate: raw.dueDate ? dayOf(raw.dueDate) : null,
    ideaSince: raw.ideaSince ? raw.ideaSince.toISOString() : null,
    nextSince: raw.nextSince ? raw.nextSince.toISOString() : null,
    completedAt: raw.completedAt ? (raw.completedAt instanceof Date ? raw.completedAt.toISOString() : raw.completedAt) : null,
    createdAt: raw.createdAt instanceof Date ? raw.createdAt.toISOString() : raw.createdAt,
    updatedAt: raw.updatedAt instanceof Date ? raw.updatedAt.toISOString() : raw.updatedAt,
  } as WorkItem;
}

async function findTies(
  database: Pick<PrismaClient, "workItem">,
  workspaceId: string,
  workItemId: string,
  toProjectId: string,
): Promise<ProjectTie[]> {
  const item = await database.workItem.findFirst({
    where: { id: workItemId, workspaceId },
    select: {
      parentId: true,
      workflowId: true,
      workflow: { select: { projectId: true } },
      _count: {
        select: {
          children: true,
          blockers: true,
          blocks: true,
          releases: true,
          specLinks: true,
          adrLinks: { where: { adr: { projectId: { not: null } } } },
        },
      },
    },
  });
  if (!item) return [];
  // A board shows the states of one workflow. An item of another would be nowhere on it.
  const other = await database.workItem.findFirst({
    where: { projectId: toProjectId, workflowId: { not: item.workflowId } },
    select: { id: true },
  });
  // One that belongs to the project here is deleted with it, and its items too.
  const owner = item.workflow.projectId;
  const { children, blockers, blocks, releases, specLinks, adrLinks } = item._count;
  const ties: [ProjectTie, boolean][] = [
    ["parent", item.parentId !== null],
    ["children", children > 0],
    ["blockers", blockers + blocks > 0],
    ["release", releases > 0],
    ["document", specLinks + adrLinks > 0],
    ["workflow", other !== null || (owner !== null && owner !== toProjectId)],
  ];
  return ties.filter(([, isTied]) => isTied).map(([tie]) => tie);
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
        completedAt: input.completedAt ?? null,
      },
      include: WITH_KEY_AND_BLOCKERS,
    });

    return toWorkItemDomain(item);
  }

  async findById(
    workspaceId: string,
    workItemId: string,
  ): Promise<WorkItem | null> {
    const item = await this.database.workItem.findFirst({
      where: { id: workItemId, workspaceId },
      include: WITH_KEY_AND_BLOCKERS,
    });
    return item ? toWorkItemDomain(item) : null;
  }

  async findByIds(workspaceId: string, workItemIds: readonly string[]): Promise<WorkItem[]> {
    if (workItemIds.length === 0) return [];
    const items = await this.database.workItem.findMany({
      where: { workspaceId, id: { in: [...workItemIds] } },
      include: WITH_KEY_AND_BLOCKERS,
    });
    return items.map(toWorkItemDomain);
  }

  async findBlockedBy(workspaceId: string, blockerId: string): Promise<WorkItem[]> {
    const items = await this.database.workItem.findMany({
      where: { workspaceId, blockers: { some: { blockerId } } },
      include: WITH_KEY_AND_BLOCKERS,
      orderBy: { number: "asc" },
    });
    return items.map(toWorkItemDomain);
  }

  async addBlocker({
    workspaceId,
    projectId,
    workItemId,
    blockerId,
  }: BlockerPair & { workspaceId: string; projectId: string }): Promise<boolean> {
    try {
      return await this.database.$transaction(async (transaction) => {
        // One at a time in a project: each pair is fine alone, and two could be a circle.
        await transaction.$queryRaw`SELECT "id" FROM "Project" WHERE "id" = ${projectId} FOR UPDATE`;
        const pairs = await transaction.workItemBlocker.findMany({
          where: { workspaceId, workItem: { projectId } },
          select: { workItemId: true, blockerId: true },
        });
        if (!isNewBlocker(pairs, { workItemId, blockerId })) return false;
        // One of them can have gone to another project while this waited for the lock.
        const here = await transaction.workItem.count({
          where: { id: { in: [workItemId, blockerId] }, workspaceId, projectId },
        });
        if (here < 2) throw new WorkItemNotFoundError();
        await transaction.workItemBlocker.create({ data: { workspaceId, workItemId, blockerId } });
        // The item says something new, and readers go by when it last changed.
        await transaction.workItem.updateMany({
          where: { id: workItemId, workspaceId },
          data: { updatedAt: new Date() },
        });
        return true;
      });
    } catch (error) {
      // One of the two was deleted since it was read.
      if ((error as { code?: string }).code === "P2003") throw new WorkItemNotFoundError();
      throw error;
    }
  }

  async removeBlocker({
    workspaceId,
    workItemId,
    blockerId,
  }: BlockerPair & { workspaceId: string }): Promise<boolean> {
    return this.database.$transaction(async (transaction) => {
      const { count } = await transaction.workItemBlocker.deleteMany({
        where: { workspaceId, workItemId, blockerId },
      });
      if (count === 0) return false;
      await transaction.workItem.updateMany({
        where: { id: workItemId, workspaceId },
        data: { updatedAt: new Date() },
      });
      return true;
    });
  }

  async findByKeys(workspaceId: string, keys: string[]): Promise<Map<string, WorkItem>> {
    if (keys.length === 0) return new Map();

    const wanted = new Set(keys);
    const parts = keys.map((key) => {
      const dash = key.lastIndexOf("-");
      return { projectKey: key.slice(0, dash), number: Number(key.slice(dash + 1)) };
    });

    // Every project and number that was named, in one query. That can also match
    // pairs nobody named (CR-1 and DEV-2 also find CR-2), which are dropped here.
    const named = {
      number: { in: [...new Set(parts.map((part) => part.number))] },
      project: {
        workspaceId,
        key: { in: [...new Set(parts.map((part) => part.projectKey))] },
      },
    };
    const [items, former] = await Promise.all([
      this.database.workItem.findMany({
        where: { workspaceId, ...named },
        include: WITH_KEY_AND_BLOCKERS,
      }),
      this.database.workItemFormerKey.findMany({
        where: named,
        select: {
          number: true,
          project: { select: { key: true } },
          workItem: { include: WITH_KEY_AND_BLOCKERS },
        },
      }),
    ]);

    return new Map(
      [
        ...items.map(toWorkItemDomain).map((item) => [item.key, item] as const),
        ...former.map(
          ({ project, number, workItem }) =>
            [`${project.key}-${number}`, toWorkItemDomain(workItem)] as const,
        ),
      ].filter(([key]) => wanted.has(key)),
    );
  }

  async findTiesToProject(
    workspaceId: string,
    workItemId: string,
    toProjectId: string,
  ): Promise<ProjectTie[]> {
    return findTies(this.database, workspaceId, workItemId, toProjectId);
  }

  async moveToProject({ workspaceId, workItemId, fromProjectId, to }: MoveToProject): Promise<WorkItem | null> {
    return this.database.$transaction(async (transaction) => {
      // Blockers and releases of a project are made under the same lock. In the same order
      // for everybody, so that two moves in opposite directions do not wait for each other.
      await transaction.$queryRaw`
        SELECT "id" FROM "Project" WHERE "id" IN (${fromProjectId}, ${to.projectId})
        ORDER BY "id" FOR UPDATE`;
      await transaction.$queryRaw`SELECT "id" FROM "WorkItem" WHERE "id" = ${workItemId} FOR UPDATE`;
      const item = await transaction.workItem.findFirst({
        where: { id: workItemId, workspaceId, projectId: fromProjectId },
        select: { number: true },
      });
      if (!item) return null;
      if ((await findTies(transaction, workspaceId, workItemId, to.projectId)).length > 0) return null;

      await transaction.workItemFormerKey.create({
        data: { projectId: fromProjectId, number: item.number, workItemId },
      });
      return toWorkItemDomain(
        await transaction.workItem.update({
          where: { id: workItemId },
          data: { projectId: to.projectId, number: to.number },
          include: WITH_KEY_AND_BLOCKERS,
        }),
      );
    });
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
      include: WITH_KEY_AND_BLOCKERS,
    });
    return items.map(toWorkItemDomain);
  }

  async findByAssignee(workspaceId: string, userId: string): Promise<WorkItem[]> {
    const items = await this.database.workItem.findMany({
      where: { workspaceId, assigneeUserId: userId },
      include: WITH_KEY_AND_BLOCKERS,
    });
    return items.map(toWorkItemDomain);
  }

  async findChildren(
    workspaceId: string,
    parentId: string,
  ): Promise<WorkItem[]> {
    const items = await this.database.workItem.findMany({
      where: { workspaceId, parentId },
      include: WITH_KEY_AND_BLOCKERS,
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
      Pick<
        WorkItem,
        "title" | "description" | "workflowStateId" | "type" | "parentId" | "assigneeUserId"
      >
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
    if (updates.nextSince !== undefined)
      data.nextSince = updates.nextSince ? new Date(updates.nextSince) : null;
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
          ...(onlyIf.assigneeUserId !== undefined && {
            assigneeUserId: onlyIf.assigneeUserId,
          }),
        },
        data,
        include: WITH_KEY_AND_BLOCKERS,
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
