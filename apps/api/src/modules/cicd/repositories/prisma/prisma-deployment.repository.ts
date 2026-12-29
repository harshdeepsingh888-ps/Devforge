import type { PrismaClient } from "../../../../generated/prisma/client.js";
import type {
  Deployment,
  DeploymentEnvironment,
  DeploymentStatus,
} from "../../cicd.types.js";
import type { ProductionRelease } from "../../delivery-metrics.js";
import type { DeploymentRepository } from "../deployment.repository.js";

export class PrismaDeploymentRepository implements DeploymentRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async create(deployment: Deployment): Promise<Deployment> {
    const created = await this.prisma.deployment.create({
      data: {
        id: deployment.id,
        workspaceId: deployment.workspaceId,
        pipelineRunId: deployment.pipelineRunId,
        environment: deployment.environment,
        status: deployment.status,
        deployedAt: new Date(deployment.deployedAt),
      },
    });

    return this.mapToDomain(created);
  }

  async findByPipelineRun(
    workspaceId: string,
    pipelineRunId: string,
  ): Promise<Deployment[]> {
    const records = await this.prisma.deployment.findMany({
      where: {
        workspaceId,
        pipelineRunId,
      },
      orderBy: { deployedAt: "desc" },
    });

    return records.map((r) => this.mapToDomain(r));
  }

  async findByCommit(
    workspaceId: string,
    commitId: string,
  ): Promise<Deployment[]> {
    const records = await this.prisma.deployment.findMany({
      where: {
        workspaceId,
        pipelineRun: {
          commitId,
        },
      },
      orderBy: { deployedAt: "desc" },
    });

    return records.map((r) => this.mapToDomain(r));
  }

  async findProductionReleases(
    workspaceId: string,
    from: Date,
    to: Date,
  ): Promise<ProductionRelease[]> {
    const released = {
      workspaceId,
      environment: "PROD",
      status: "DEPLOYED",
    } as const;

    const records = await this.prisma.deployment.findMany({
      where: { ...released, deployedAt: { gte: from, lte: to } },
      orderBy: { deployedAt: "asc" },
      select: {
        id: true,
        deployedAt: true,
        pipelineRun: {
          select: {
            commit: {
              select: {
                id: true,
                committedAt: true,
                // Every run of this commit, to find when it first went out.
                pipelineRuns: {
                  select: {
                    deployments: {
                      where: released,
                      orderBy: { deployedAt: "asc" },
                      take: 1,
                      select: { deployedAt: true },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });

    return records.map(({ id, deployedAt, pipelineRun: { commit } }) => {
      const times = commit.pipelineRuns
        .flatMap((run) => run.deployments)
        .map((deployment) => deployment.deployedAt.getTime());

      return {
        id,
        deployedAt: deployedAt.toISOString(),
        commitId: commit.id,
        committedAt: commit.committedAt.toISOString(),
        firstDeployedAt: new Date(Math.min(...times)).toISOString(),
      };
    });
  }

  private mapToDomain(raw: any): Deployment {
    return {
      id: raw.id,
      workspaceId: raw.workspaceId,
      pipelineRunId: raw.pipelineRunId,
      environment: raw.environment as DeploymentEnvironment,
      status: raw.status as DeploymentStatus,
      deployedAt: raw.deployedAt.toISOString(),
      createdAt: raw.createdAt.toISOString(),
    };
  }
}
