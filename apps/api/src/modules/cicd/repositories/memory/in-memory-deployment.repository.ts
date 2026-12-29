import type { CommitRepository } from "../../../git/repositories/commit.repository.js";
import type { Deployment } from "../../cicd.types.js";
import type { ProductionRelease } from "../../delivery-metrics.js";
import type { DeploymentRepository } from "../deployment.repository.js";
import type { PipelineRunRepository } from "../pipeline-run.repository.js";

export class InMemoryDeploymentRepository implements DeploymentRepository {
  private readonly deployments = new Map<string, Deployment>();

  /** Deployments only know their run, so runs and commits are looked up. */
  constructor(
    private readonly runs: PipelineRunRepository,
    private readonly commits: CommitRepository,
  ) {}

  async create(deployment: Deployment): Promise<Deployment> {
    this.deployments.set(deployment.id, { ...deployment });
    return { ...deployment };
  }

  async findByPipelineRun(
    workspaceId: string,
    pipelineRunId: string,
  ): Promise<Deployment[]> {
    return this.inWorkspace(workspaceId).filter(
      (deployment) => deployment.pipelineRunId === pipelineRunId,
    );
  }

  async findByCommit(
    workspaceId: string,
    commitId: string,
  ): Promise<Deployment[]> {
    const runs = await this.runs.findByCommit(workspaceId, commitId);
    const runIds = new Set(runs.map((run) => run.id));

    return this.inWorkspace(workspaceId).filter((deployment) =>
      runIds.has(deployment.pipelineRunId),
    );
  }

  async findProductionReleases(
    workspaceId: string,
    from: Date,
    to: Date,
  ): Promise<ProductionRelease[]> {
    const releases: ProductionRelease[] = [];

    for (const deployment of this.inWorkspace(workspaceId)) {
      const deployedAt = new Date(deployment.deployedAt);
      const run = await this.runs.findById(
        workspaceId,
        deployment.pipelineRunId,
      );
      const commit =
        run && (await this.commits.findById(workspaceId, run.commitId));

      if (
        !commit ||
        !isProductionRelease(deployment) ||
        deployedAt < from ||
        deployedAt > to
      ) {
        continue;
      }

      const sameCommit = await this.findByCommit(workspaceId, commit.id);
      const times = sameCommit
        .filter(isProductionRelease)
        .map((other) => Date.parse(other.deployedAt));

      releases.push({
        id: deployment.id,
        deployedAt: deployedAt.toISOString(),
        commitId: commit.id,
        committedAt: commit.committedAt,
        firstDeployedAt: new Date(Math.min(...times)).toISOString(),
      });
    }

    return releases.sort((a, b) => a.deployedAt.localeCompare(b.deployedAt));
  }

  /** Newest first, like the database version. */
  private inWorkspace(workspaceId: string): Deployment[] {
    return [...this.deployments.values()]
      .filter((deployment) => deployment.workspaceId === workspaceId)
      .sort((a, b) => Date.parse(b.deployedAt) - Date.parse(a.deployedAt))
      .map((deployment) => ({ ...deployment }));
  }
}

function isProductionRelease(deployment: Deployment): boolean {
  return (
    deployment.environment === "PROD" && deployment.status === "DEPLOYED"
  );
}
