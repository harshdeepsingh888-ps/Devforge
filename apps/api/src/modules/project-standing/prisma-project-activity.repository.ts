import type { PrismaClient } from "../../generated/prisma/client.js";
import {
  RECENT_LIMIT,
  type ActivityCommit,
  type ActivityNote,
  type ProjectActivity,
  type ProjectActivityRepository,
} from "./project-activity.js";

const NOTE = {
  workItemId: true,
  authorUserId: true,
  content: true,
  byAssistant: true,
  createdAt: true,
} as const;

export class PrismaProjectActivityRepository implements ProjectActivityRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async read(
    workspaceId: string,
    projectId: string,
    itemIds: readonly string[],
  ): Promise<ProjectActivity> {
    const inProject = { workspaceId, workItem: { workspaceId, projectId } };
    const ofItems = { ...inProject, workItemId: { in: [...itemIds] } };
    const commitFields = {
      id: true,
      externalId: true,
      message: true,
      authorName: true,
      committedAt: true,
      url: true,
      workItemLinks: { where: inProject, select: { workItemId: true } },
    } as const;

    const [recentNotes, recentCommits, lastNotes, lastLinks, lastChanges, lastChange] =
      await Promise.all([
        this.prisma.comment.findMany({
          where: inProject,
          orderBy: { createdAt: "desc" },
          take: RECENT_LIMIT,
          select: NOTE,
        }),
        this.prisma.commit.findMany({
          where: { workspaceId, workItemLinks: { some: inProject } },
          orderBy: { committedAt: "desc" },
          take: RECENT_LIMIT,
          select: commitFields,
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

    const toNote = (note: Omit<ActivityNote, "createdAt"> & { createdAt: Date }): ActivityNote => ({
      ...note,
      createdAt: note.createdAt.toISOString(),
    });
    const toCommit = ({
      externalId,
      committedAt,
      workItemLinks,
      ...commit
    }: (typeof recentCommits)[number]): ActivityCommit => ({
      ...commit,
      sha: externalId,
      committedAt: committedAt.toISOString(),
      workItemIds: workItemLinks.map(({ workItemId }) => workItemId),
    });

    return {
      recentNotes: recentNotes.map(toNote),
      recentCommits: recentCommits.map(toCommit),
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
    };
  }
}
