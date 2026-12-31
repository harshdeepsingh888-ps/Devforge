import { randomUUID } from "node:crypto";

import type { PrismaClient } from "../../generated/prisma/client.js";

export interface NewProjectRelease {
  workspaceId: string;
  projectId: string;
  authorUserId: string;
  name: string;
  /** Made by a tool such as Claude, on behalf of the author. */
  byAssistant: boolean;
  assistantName: string | null;
}

/** A version somebody released, and the items that were finished for it. */
export interface ProjectRelease extends Omit<NewProjectRelease, "authorUserId"> {
  id: string;
  /** Null when the person's account is gone. */
  authorUserId: string | null;
  createdAt: string;
  itemIds: string[];
}

export interface DoneItem {
  id: string;
  completedAt: string | null;
}

/**
 * What no release has yet. An item that was opened again after a release and finished
 * once more counts again.
 */
export function notReleased<T extends DoneItem>(
  done: readonly T[],
  releases: readonly Pick<ProjectRelease, "createdAt" | "itemIds">[],
): T[] {
  const releasedAt = new Map<string, number>();
  for (const { createdAt, itemIds } of releases) {
    const at = Date.parse(createdAt);
    for (const id of itemIds) releasedAt.set(id, Math.max(at, releasedAt.get(id) ?? 0));
  }
  return done.filter(({ id, completedAt }) => {
    const at = releasedAt.get(id);
    return at === undefined || (completedAt !== null && Date.parse(completedAt) > at);
  });
}

export interface ProjectReleaseRepository {
  /** Puts in what no release has yet. Two people at once make one release, not two. */
  add(
    release: NewProjectRelease,
    done: readonly DoneItem[],
  ): Promise<"added" | "name-taken" | "nothing-new">;
  /** All of a project, newest first. */
  findByProject(workspaceId: string, projectId: string): Promise<ProjectRelease[]>;
  /** Of all projects, newest first. */
  findRecent(
    workspaceId: string,
    window: { since: Date; limit: number },
  ): Promise<Omit<ProjectRelease, "itemIds">[]>;
  /** Without those that have none. */
  countItems(releaseIds: readonly string[]): Promise<Map<string, number>>;
  remove(workspaceId: string, projectId: string, releaseId: string): Promise<void>;
}

export class PrismaProjectReleaseRepository implements ProjectReleaseRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async add(
    release: NewProjectRelease,
    done: readonly DoneItem[],
  ): Promise<"added" | "name-taken" | "nothing-new"> {
    const { workspaceId, projectId, name } = release;
    return this.prisma.$transaction(async (transaction) => {
      // Holds the project until the end, so that a second release sees this one.
      await transaction.$queryRaw`SELECT "id" FROM "Project" WHERE "id" = ${projectId} FOR UPDATE`;
      const earlier = await readReleases(transaction, workspaceId, projectId);
      if (earlier.some((one) => one.name === name)) return "name-taken";
      // One can have been deleted, or gone to another project, since `done` was read.
      const items = await transaction.workItem.findMany({
        where: { projectId, id: { in: notReleased(done, earlier).map(({ id }) => id) } },
        select: { id: true },
      });
      if (items.length === 0) return "nothing-new";

      await transaction.projectRelease.create({
        data: {
          ...release,
          items: { createMany: { data: items.map(({ id }) => ({ workItemId: id })) } },
        },
      });
      return "added";
    });
  }

  findByProject(workspaceId: string, projectId: string): Promise<ProjectRelease[]> {
    return readReleases(this.prisma, workspaceId, projectId);
  }

  async findRecent(workspaceId: string, { since, limit }: { since: Date; limit: number }) {
    const releases = await this.prisma.projectRelease.findMany({
      where: { workspaceId, createdAt: { gte: since } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit,
    });
    return releases.map((release) => ({ ...release, createdAt: release.createdAt.toISOString() }));
  }

  async countItems(releaseIds: readonly string[]): Promise<Map<string, number>> {
    const counts = await this.prisma.projectReleaseItem.groupBy({
      by: ["releaseId"],
      where: { releaseId: { in: [...releaseIds] } },
      _count: true,
    });
    return new Map(counts.map(({ releaseId, _count }) => [releaseId, _count]));
  }

  async remove(workspaceId: string, projectId: string, id: string): Promise<void> {
    await this.prisma.projectRelease.deleteMany({ where: { id, workspaceId, projectId } });
  }
}

async function readReleases(
  database: Pick<PrismaClient, "projectRelease">,
  workspaceId: string,
  projectId: string,
): Promise<ProjectRelease[]> {
  const releases = await database.projectRelease.findMany({
    where: { workspaceId, projectId },
    include: { items: { select: { workItemId: true } } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  return releases.map(({ items, createdAt, ...release }) => ({
    ...release,
    createdAt: createdAt.toISOString(),
    itemIds: items.map(({ workItemId }) => workItemId),
  }));
}

export class InMemoryProjectReleaseRepository implements ProjectReleaseRepository {
  private releases: ProjectRelease[] = [];

  async add(
    release: NewProjectRelease,
    done: readonly DoneItem[],
  ): Promise<"added" | "name-taken" | "nothing-new"> {
    const earlier = this.of(release.workspaceId, release.projectId);
    if (earlier.some(({ name }) => name === release.name)) return "name-taken";
    const items = notReleased(done, earlier);
    if (items.length === 0) return "nothing-new";
    this.releases.unshift({
      ...release,
      id: randomUUID(),
      createdAt: new Date().toISOString(),
      itemIds: items.map(({ id }) => id),
    });
    return "added";
  }

  async findByProject(workspaceId: string, projectId: string): Promise<ProjectRelease[]> {
    return this.of(workspaceId, projectId);
  }

  async findRecent(workspaceId: string, { since, limit }: { since: Date; limit: number }) {
    return this.releases
      .filter(
        (one) => one.workspaceId === workspaceId && Date.parse(one.createdAt) >= since.getTime(),
      )
      .slice(0, limit);
  }

  async countItems(releaseIds: readonly string[]): Promise<Map<string, number>> {
    return new Map(
      this.releases
        .filter(({ id }) => releaseIds.includes(id))
        .map(({ id, itemIds }) => [id, itemIds.length]),
    );
  }

  async remove(workspaceId: string, projectId: string, releaseId: string): Promise<void> {
    this.releases = this.releases.filter(
      (one) =>
        one.id !== releaseId || one.workspaceId !== workspaceId || one.projectId !== projectId,
    );
  }

  private of(workspaceId: string, projectId: string): ProjectRelease[] {
    return this.releases.filter(
      (one) => one.workspaceId === workspaceId && one.projectId === projectId,
    );
  }
}
