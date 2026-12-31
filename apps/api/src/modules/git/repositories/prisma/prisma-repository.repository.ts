import type { PrismaClient } from "../../../../generated/prisma/client.js";
import { DuplicateRepositoryError } from "../../git.errors.js";
import type { Repository } from "../../git.types.js";
import {
  MAX_LISTED_REPOSITORIES,
  type RepositoryRepository,
} from "../repository.repository.js";

export class PrismaRepositoryRepository implements RepositoryRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async create(repository: Repository): Promise<Repository> {
    try {
      const created = await this.prisma.repository.create({
        data: {
          id: repository.id,
          workspaceId: repository.workspaceId,
          name: repository.name,
          provider: repository.provider,
          externalId: repository.externalId,
          url: repository.url,
          projectId: repository.projectId,
          lastDeliveryAt: repository.lastDeliveryAt,
        },
      });

      return this.mapToDomain(created);
    } catch (error) {
      if ((error as { code?: string }).code === "P2002") {
        throw new DuplicateRepositoryError();
      }
      throw error;
    }
  }

  async findById(workspaceId: string, id: string): Promise<Repository | null> {
    const found = await this.prisma.repository.findFirst({
      where: {
        id,
        workspaceId,
      },
    });

    return found ? this.mapToDomain(found) : null;
  }

  async findByIdInAnyWorkspace(id: string): Promise<Repository | null> {
    const found = await this.prisma.repository.findUnique({ where: { id } });

    return found ? this.mapToDomain(found) : null;
  }

  async findByWorkspace(workspaceId: string): Promise<Repository[]> {
    const repositories = await this.prisma.repository.findMany({
      where: { workspaceId },
      orderBy: { createdAt: "desc" },
      take: MAX_LISTED_REPOSITORIES,
    });

    return repositories.map((r) => this.mapToDomain(r));
  }

  async findReachedInAnyWorkspace(limit: number): Promise<Repository[]> {
    const repositories = await this.prisma.repository.findMany({
      // The demo's made-up repository has no owner in its name.
      where: { lastDeliveryAt: { not: null }, externalId: { contains: "/" } },
      orderBy: { lastDeliveryAt: "desc" },
      take: limit,
    });

    return repositories.map((r) => this.mapToDomain(r));
  }

  async setMovesItems(
    workspaceId: string,
    id: string,
    on: { since: Date; asUserId: string } | null,
  ): Promise<boolean> {
    const { count } = await this.prisma.repository.updateMany({
      where: { id, workspaceId },
      data: {
        movesItemsSince: on?.since ?? null,
        movesItemsAsUserId: on?.asUserId ?? null,
      },
    });
    return count > 0;
  }

  async setProject(workspaceId: string, id: string, projectId: string | null): Promise<boolean> {
    const { count } = await this.prisma.repository.updateMany({
      where: { id, workspaceId },
      data: { projectId },
    });
    return count > 0;
  }

  async recordDelivery(id: string, at: Date): Promise<void> {
    // updateMany, because it may have been removed in the meantime.
    await this.prisma.repository.updateMany({
      where: { id },
      data: { lastDeliveryAt: at },
    });
  }

  async deleteWithoutCommits(
    workspaceId: string,
    id: string,
  ): Promise<boolean> {
    const { count } = await this.prisma.repository.deleteMany({
      where: { id, workspaceId, commits: { none: {} } },
    });
    return count > 0;
  }

  private mapToDomain(raw: any): Repository {
    return {
      id: raw.id,
      workspaceId: raw.workspaceId,
      name: raw.name,
      provider: raw.provider,
      externalId: raw.externalId,
      url: raw.url,
      projectId: raw.projectId,
      lastDeliveryAt: raw.lastDeliveryAt?.toISOString() ?? null,
      movesItemsSince: raw.movesItemsSince?.toISOString() ?? null,
      movesItemsAsUserId: raw.movesItemsAsUserId,
      createdAt: raw.createdAt.toISOString(),
      updatedAt: raw.updatedAt.toISOString(),
    };
  }
}
