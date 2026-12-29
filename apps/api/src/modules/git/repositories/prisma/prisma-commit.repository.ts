import type { PrismaClient } from "../../../../generated/prisma/client.js";
import type { Commit } from "../../git.types.js";
import type { CommitRepository } from "../commit.repository.js";

export class PrismaCommitRepository implements CommitRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async create(commit: Commit): Promise<Commit> {
    const created = await this.prisma.commit.create({
      data: {
        id: commit.id,
        workspaceId: commit.workspaceId,
        repositoryId: commit.repositoryId,
        externalId: commit.externalId,
        message: commit.message,
        authorName: commit.authorName,
        authorEmail: commit.authorEmail,
        committedAt: new Date(commit.committedAt),
        url: commit.url,
      },
    });

    return this.mapToDomain(created);
  }

  async createMissing(
    repositoryId: string,
    commits: Commit[],
  ): Promise<Commit[]> {
    const column = (field: keyof Commit) =>
      commits.map((commit) => commit[field]);

    // One array per column. createMany sends every value on its own, which took
    // seconds for a big push, and GitHub hangs up after ten. The times are written
    // out because the columns' own default is in the session's time zone, not UTC.
    await this.prisma.$executeRaw`
      INSERT INTO "Commit" (
        "id", "workspaceId", "repositoryId", "externalId", "message",
        "authorName", "authorEmail", "committedAt", "url",
        "createdAt", "updatedAt"
      )
      SELECT
        "id", "workspaceId", ${repositoryId}, "externalId", "message",
        "authorName", "authorEmail", "committedAt", "url",
        now() AT TIME ZONE 'UTC', now() AT TIME ZONE 'UTC'
      FROM unnest(
        ${column("id")}::text[],
        ${column("workspaceId")}::text[],
        ${column("externalId")}::text[],
        ${column("message")}::text[],
        ${column("authorName")}::text[],
        ${column("authorEmail")}::text[],
        ${commits.map((commit) => new Date(commit.committedAt).toISOString())}::timestamp[],
        ${column("url")}::text[]
      ) AS pushed (
        "id", "workspaceId", "externalId", "message",
        "authorName", "authorEmail", "committedAt", "url"
      )
      ON CONFLICT ("repositoryId", "externalId") DO NOTHING`;

    const stored = await this.prisma.commit.findMany({
      where: {
        repositoryId,
        externalId: { in: commits.map((commit) => commit.externalId) },
      },
    });

    return stored.map((commit) => this.mapToDomain(commit));
  }

  async findByExternalId(
    repositoryId: string,
    sha: string,
  ): Promise<Commit | null> {
    const found = await this.prisma.commit.findUnique({
      where: {
        repositoryId_externalId: {
          repositoryId,
          externalId: sha,
        },
      },
    });

    return found ? this.mapToDomain(found) : null;
  }

  async findById(workspaceId: string, id: string): Promise<Commit | null> {
    const found = await this.prisma.commit.findFirst({
      where: {
        id,
        workspaceId,
      },
    });

    return found ? this.mapToDomain(found) : null;
  }

  async countByRepository(workspaceId: string): Promise<Map<string, number>> {
    const groups = await this.prisma.commit.groupBy({
      by: ["repositoryId"],
      where: { workspaceId },
      _count: { _all: true },
    });

    return new Map(
      groups.map((group) => [group.repositoryId, group._count._all]),
    );
  }

  async listByWorkspace(workspaceId: string): Promise<Commit[]> {
    const commits = await this.prisma.commit.findMany({
      where: { workspaceId },
      orderBy: { committedAt: "desc" },
    });

    return commits.map((c) => this.mapToDomain(c));
  }

  private mapToDomain(raw: any): Commit {
    return {
      id: raw.id,
      workspaceId: raw.workspaceId,
      repositoryId: raw.repositoryId,
      externalId: raw.externalId,
      message: raw.message,
      authorName: raw.authorName,
      authorEmail: raw.authorEmail,
      committedAt: raw.committedAt.toISOString(),
      url: raw.url,
      createdAt: raw.createdAt.toISOString(),
      updatedAt: raw.updatedAt.toISOString(),
    };
  }
}
