import type { FastifyPluginAsync } from "fastify";

import { deliveryMetricsSchema } from "../cicd/cicd.schemas.js";
import type { DeploymentRepository } from "../cicd/repositories/deployment.repository.js";
import type { WorkItemRepository } from "../work-management/repositories/work-item.repository.js";
import { createWorkspaceTenantGuard } from "../workspaces/plugins/workspace-tenant.plugin.js";
import type { WorkspaceService } from "../workspaces/services/workspace.service.js";
import type { ItemThreadRepository } from "./item-thread.js";
import { describeReleases, type ReleasedCommitRepository } from "./release.js";

export interface TraceabilityRoutesOptions {
  workspaceService: WorkspaceService;
  workItemRepository: WorkItemRepository;
  itemThreadRepository: ItemThreadRepository;
  deploymentRepository: DeploymentRepository;
  releasedCommitRepository: ReleasedCommitRepository;
}

const text = { type: "string" } as const;
const listOf = (properties: Record<string, unknown>) => ({
  type: "array",
  items: { type: "object", properties },
});

const itemThreadSchema = {
  params: {
    type: "object",
    additionalProperties: false,
    required: ["workspaceId", "workItemId"],
    properties: { workspaceId: text, workItemId: text },
  },
  response: {
    200: {
      type: "object",
      properties: {
        data: {
          type: "object",
          properties: {
            decisions: listOf({
              id: text,
              title: text,
              status: text,
              decision: text,
            }),
            pullRequests: listOf({
              id: text,
              number: { type: "integer" },
              title: text,
              state: text,
              authorName: text,
              url: text,
              openedAt: text,
              closedAt: { type: ["string", "null"] },
            }),
            pullRequestCount: { type: "integer" },
            commits: listOf({
              id: text,
              sha: text,
              message: text,
              authorName: text,
              committedAt: text,
              url: text,
              builds: listOf({
                id: text,
                pipelineName: text,
                status: text,
                startedAt: text,
                deployments: listOf({
                  id: text,
                  environment: text,
                  status: text,
                  deployedAt: text,
                }),
              }),
            }),
            commitCount: { type: "integer" },
          },
        },
      },
    },
  },
};

const releasesSchema = {
  params: deliveryMetricsSchema.params,
  querystring: deliveryMetricsSchema.querystring,
  response: {
    200: {
      type: "object",
      properties: {
        data: listOf({
          id: text,
          deployedAt: text,
          isFirst: { type: "boolean" },
          leadTimeMs: { type: "integer", nullable: true },
          commit: {
            type: "object",
            properties: {
              id: text,
              sha: text,
              message: text,
              authorName: text,
              url: text,
              workItems: listOf({ id: text, projectId: text, title: text }),
            },
          },
        }),
      },
    },
  },
};

const DAY_MS = 24 * 60 * 60 * 1000;

export const traceabilityRoutes: FastifyPluginAsync<
  TraceabilityRoutesOptions
> = async (app, options) => {
  const {
    workspaceService,
    workItemRepository,
    itemThreadRepository,
    deploymentRepository,
    releasedCommitRepository,
  } = options;

  app.addHook("preHandler", createWorkspaceTenantGuard(workspaceService));

  // The decisions, commits, builds and deployments behind one work item.
  app.get<{ Params: { workspaceId: string; workItemId: string } }>(
    "/work-items/:workItemId/thread",
    { schema: itemThreadSchema },
    async (request, reply) => {
      const { workspaceId, workItemId } = request.params;

      if (!(await workItemRepository.findById(workspaceId, workItemId))) {
        return reply.code(404).send({
          error: "WORK_ITEM_NOT_FOUND",
          message: "Work item not found.",
        });
      }

      return {
        data: await itemThreadRepository.findByWorkItem(
          workspaceId,
          workItemId,
        ),
      };
    },
  );

  // What reached production: the releases that /delivery-metrics counts.
  app.get<{ Params: { workspaceId: string }; Querystring: { days: number } }>(
    "/releases",
    { schema: releasesSchema },
    async (request) => {
      const { workspaceId } = request.params;
      const to = new Date();
      const from = new Date(to.getTime() - request.query.days * DAY_MS);

      return {
        data: await describeReleases(
          workspaceId,
          await deploymentRepository.findProductionReleases(workspaceId, from, to),
          releasedCommitRepository,
        ),
      };
    },
  );
};
