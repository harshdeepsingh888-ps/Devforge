import { randomUUID } from "node:crypto";

import type { PrismaClient } from "../../generated/prisma/client.js";

export interface NewProjectNote {
  workspaceId: string;
  projectId: string;
  authorUserId: string;
  content: string;
  byAssistant: boolean;
  assistantName: string | null;
}

export interface ProjectNote extends NewProjectNote {
  id: string;
  createdAt: string;
}

/** Notes are only ever added. A newer one takes the place of the last. */
export interface ProjectNoteRepository {
  add(note: NewProjectNote): Promise<ProjectNote>;
  /** Newest first. */
  findRecent(workspaceId: string, projectId: string, limit: number): Promise<ProjectNote[]>;
}

export class PrismaProjectNoteRepository implements ProjectNoteRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async add(note: NewProjectNote): Promise<ProjectNote> {
    const added = await this.prisma.projectNote.create({ data: note });
    return { ...added, createdAt: added.createdAt.toISOString() };
  }

  async findRecent(workspaceId: string, projectId: string, limit: number): Promise<ProjectNote[]> {
    const notes = await this.prisma.projectNote.findMany({
      where: { workspaceId, projectId },
      orderBy: { createdAt: "desc" },
      take: limit,
    });
    return notes.map((note) => ({ ...note, createdAt: note.createdAt.toISOString() }));
  }
}

export class InMemoryProjectNoteRepository implements ProjectNoteRepository {
  private readonly notes: ProjectNote[] = [];

  async add(note: NewProjectNote): Promise<ProjectNote> {
    const added = { ...note, id: randomUUID(), createdAt: new Date().toISOString() };
    this.notes.unshift(added);
    return added;
  }

  async findRecent(workspaceId: string, projectId: string, limit: number): Promise<ProjectNote[]> {
    return this.notes
      .filter((note) => note.workspaceId === workspaceId && note.projectId === projectId)
      .slice(0, limit);
  }
}
