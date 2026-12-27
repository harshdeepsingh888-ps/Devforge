import type { Deployment } from "../cicd.types.js";
import type { ProductionRelease } from "../delivery-metrics.js";

export interface DeploymentRepository {
  create(deployment: Deployment): Promise<Deployment>;

  findByPipelineRun(
    workspaceId: string,
    pipelineRunId: string,
  ): Promise<Deployment[]>;

  findByCommit(
    workspaceId: string,
    commitId: string,
  ): Promise<Deployment[]>;

  /** Successful production deployments in a period, oldest first. */
  findProductionReleases(
    workspaceId: string,
    from: Date,
    to: Date,
  ): Promise<ProductionRelease[]>;
}
