import type { PrismaClient } from "../../generated/prisma/client.js";
import type {
  ActivityCommit,
  ActivityNote,
  LooseCommits,
  ProjectActivity,
  ProjectActivityRepository,
  ProjectTimeline,
  TimelineWindow,
} from "./project-activity.js";

/** How the messages begin that Git and GitHub write for a merge. */
const MERGES = [
  "Merge pull request ",
  "Merge branch ",
  "Merge remote-tracking branch ",
  "Merge tag ",
  "Merge origin/",
];

/** Commits in the project's repositories that name no item, without merges. */
const looseIn = (projectId: string) => ({
  repository: { projectId },
  workItemLinks: { none: {} },
  NOT: MERGES.map((start) => ({ message: { startsWith: start } })),
});

const NOTE = {
  workItemId: true,
  authorUserId: true,
  content: true,
  byAssistant: true,
  assistantName: true,
  createdAt: true,
} as const;

const commitOf = (inProject: { workspaceId: string; workItem: { workspaceId: string; projectId: string } }) =>
  ({
    id: true,
    externalId: true,
    message: true,
    authorName: true,
    committedAt: true,
    url: true,
    workItemLinks: { where: inProject, select: { workItemId: true } },
  }) as const;

const toNote = (note: Omit<ActivityNote, "createdAt"> & { createdAt: Date }): ActivityNote => ({
  ...note,
  createdAt: note.createdAt.toISOString(),
});

const toCommit = ({
  externalId,
  committedAt,
  workItemLinks,
  ...commit
}: Omit<ActivityCommit, "sha" | "committedAt" | "workItemIds"> & {
  externalId: string;
  committedAt: Date;
  workItemLinks: { workItemId: string }[];
}): ActivityCommit => ({
  ...commit,
  sha: externalId,
  committedAt: committedAt.toISOString(),
  workItemIds: workItemLinks.map(({ workItemId }) => workItemId),
});

export class PrismaProjectActivityRepository implements ProjectActivityRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async read(
    workspaceId: string,
    projectId: string,
    itemIds: readonly string[],
  ): Promise<ProjectActivity> {
    const inProject = { workspaceId, workItem: { workspaceId, projectId } };
    const ofItems = { ...inProject, workItemId: { in: [...itemIds] } };
    const commitFields = commitOf(inProject);

    const [lastCommit, lastNotes, lastLinks, lastChanges, lastChange] =
      await Promise.all([
        this.prisma.commit.findFirst({
          where: {
            workspaceId,
            OR: [
              { workItemLinks: { some: inProject } },
              looseIn(projectId),
            ],
          },
          orderBy: { committedAt: "desc" },
          select: { committedAt: true },
        }),
        this.prisma.comment.findMany({
          where: ofItems,
          orderBy: { createdAt: "desc" },
          distinct: ["workItemId"],
          select: NOTE,
        }),
        this.prisma.commitWorkItemLink.findMany({
          where: ofItems,
          orderBy: { commit: { committedAt: "desc" } },
          distinct: ["workItemId"],
          select: { workItemId: true, commit: { select: commitFields } },
        }),
        this.prisma.workItemHistory.findMany({
          where: ofItems,
          orderBy: { createdAt: "desc" },
          distinct: ["workItemId", "action"],
          select: { workItemId: true, action: true, createdAt: true },
        }),
        this.prisma.workItemHistory.findFirst({
          where: inProject,
          orderBy: { createdAt: "desc" },
          select: { createdAt: true },
        }),
      ]);

    return {
      lastNotes: lastNotes.map(toNote),
      lastCommits: lastLinks.map(({ workItemId, commit }) => ({
        workItemId,
        commit: toCommit(commit),
      })),
      lastChanges: lastChanges.map((change) => ({
        ...change,
        createdAt: change.createdAt.toISOString(),
      })),
      lastChangeAt: lastChange?.createdAt.toISOString() ?? null,
      lastCommitAt: lastCommit?.committedAt.toISOString() ?? null,
    };
  }

  async readLooseCommits(
    workspaceId: string,
    projectId: string,
    { limit, since }: TimelineWindow,
  ): Promise<LooseCommits> {
    const where = {
      workspaceId,
      ...looseIn(projectId),
      ...(since && { committedAt: { gte: since } }),
    };
    const [commits, count, own, unassigned] = await Promise.all([
      this.prisma.commit.findMany({
        where,
        orderBy: { committedAt: "desc" },
        take: limit,
        select: commitOf({ workspaceId, workItem: { workspaceId, projectId } }),
      }),
      this.prisma.commit.count({ where }),
      this.prisma.repository.count({ where: { workspaceId, projectId } }),
      this.prisma.repository.count({ where: { workspaceId, projectId: null } }),
    ]);
    return { commits: commits.map(toCommit), count, mayMiss: own === 0 && unassigned > 0 };
  }

  async readTimeline(
    workspaceId: string,
    projectId: string,
    { limit, since }: TimelineWindow,
  ): Promise<ProjectTimeline> {
    const inProject = { workspaceId, workItem: { workspaceId, projectId } };
    const created = {
      where: { ...inProject, ...(since && { createdAt: { gte: since } }) },
      orderBy: { createdAt: "desc" },
      take: limit,
    } as const;

    const [notes, commits, changes] = await Promise.all([
      this.prisma.comment.findMany({ ...created, select: NOTE }),
      this.prisma.commit.findMany({
        where: {
          workspaceId,
          workItemLinks: { some: inProject },
          ...(since && { committedAt: { gte: since } }),
        },
        orderBy: { committedAt: "desc" },
        take: limit,
        select: commitOf(inProject),
      }),
      this.prisma.workItemHistory.findMany({
        ...created,
        where: { ...created.where, action: { not: "COMMENTED" } },
      }),
    ]);

    return {
      notes: notes.map(toNote),
      commits: commits.map(toCommit),
      changes: changes.map((change) => ({ ...change, createdAt: change.createdAt.toISOString() })),
    };
  }
}
