import type { PrismaClient } from "../../generated/prisma/client.js";
import { prisma } from "../../infrastructure/database/prisma.js";
import { deriveProjectKey, firstFreeKey } from "./project-key.js";
import type { ProjectRepository } from "./project.repository.js";
import type {
  CreateProjectInput,
  Project,
  ProjectStatus,
} from "./project.types.js";

type ProjectDatabaseClient = Pick<PrismaClient, "project">;

/** Tries at a free key when projects are created at the same moment. */
const MAX_KEY_ATTEMPTS = 5;

function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === "P2002";
}

function toProjectDomain(raw: any): Project {
  return {
    id: raw.id,
    workspaceId: raw.workspaceId,
    name: raw.name,
    key: raw.key,
    description: raw.description ?? null,
    status: raw.status as ProjectStatus,
    createdAt: raw.createdAt instanceof Date ? raw.createdAt.toISOString() : raw.createdAt,
    updatedAt: raw.updatedAt instanceof Date ? raw.updatedAt.toISOString() : raw.updatedAt,
  };
}

export class PrismaProjectRepository implements ProjectRepository {
  constructor(
    private readonly database: ProjectDatabaseClient = prisma,
  ) {}

  async create(input: CreateProjectInput): Promise<Project> {
    const base = input.key ?? deriveProjectKey(input.name);

    for (let attempt = 1; ; attempt += 1) {
      const siblings = await this.database.project.findMany({
        where: { workspaceId: input.workspaceId },
        select: { key: true },
      });

      try {
        const project = await this.database.project.create({
          data: {
            workspaceId: input.workspaceId,
            name: input.name.trim(),
            key: firstFreeKey(
              base,
              new Set(siblings.map((sibling) => sibling.key)),
            ),
            description: input.description ?? null,
          },
        });

        return toProjectDomain(project);
      } catch (error) {
        // Someone else took the key between the read and the insert.
        if (!isUniqueViolation(error) || attempt >= MAX_KEY_ATTEMPTS) {
          throw error;
        }
      }
    }
  }

  async findAllByWorkspaceId(workspaceId: string): Promise<Project[]> {
    const projects = await this.database.project.findMany({
      where: { workspaceId },
      // Without an order, a project changed its place whenever its row was written.
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
    return projects.map(toProjectDomain);
  }

  async findById(
    workspaceId: string,
    projectId: string,
  ): Promise<Project | null> {
    const project = await this.database.project.findFirst({
      where: { id: projectId, workspaceId },
    });
    return project ? toProjectDomain(project) : null;
  }

  async updateStatus(
    workspaceId: string,
    projectId: string,
    status: ProjectStatus,
  ): Promise<Project | null> {
    const existing = await this.findById(workspaceId, projectId);
    if (!existing) return null;

    const updated = await this.database.project.update({
      where: { id: projectId },
      data: { status },
    });

    return toProjectDomain(updated);
  }

  async rename(
    workspaceId: string,
    projectId: string,
    name: string,
  ): Promise<Project | null> {
    const [renamed] = await this.database.project.updateManyAndReturn({
      where: { id: projectId, workspaceId },
      data: { name },
    });
    return renamed ? toProjectDomain(renamed) : null;
  }

  async setDescription(
    workspaceId: string,
    projectId: string,
    description: string | null,
    seen: string | null,
  ): Promise<Project | null> {
    const [updated] = await this.database.project.updateManyAndReturn({
      where: { id: projectId, workspaceId, description: seen },
      data: { description },
    });
    return updated ? toProjectDomain(updated) : null;
  }

  async allocateItemNumber(
    workspaceId: string,
    projectId: string,
  ): Promise<number | null> {
    // One UPDATE, so the database hands each caller a different number.
    const [updated] = await this.database.project.updateManyAndReturn({
      where: { id: projectId, workspaceId },
      data: { lastItemNumber: { increment: 1 } },
      select: { lastItemNumber: true },
    });

    return updated?.lastItemNumber ?? null;
  }

  async delete(
    workspaceId: string,
    projectId: string,
  ): Promise<boolean> {
    const existing = await this.findById(workspaceId, projectId);
    if (!existing) return false;

    await this.database.project.delete({
      where: { id: projectId },
    });

    return true;
  }
}

