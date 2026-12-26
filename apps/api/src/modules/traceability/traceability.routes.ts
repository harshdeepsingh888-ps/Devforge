import type { FastifyPluginAsync } from "fastify";

import type { WorkItemRepository } from "../work-management/repositories/work-item.repository.js";
import { createWorkspaceTenantGuard } from "../workspaces/plugins/workspace-tenant.plugin.js";
import type { WorkspaceService } from "../workspaces/services/workspace.service.js";
import type { ItemThreadRepository } from "./item-thread.js";

export interface TraceabilityRoutesOptions {
  workspaceService: WorkspaceService;
  workItemRepository: WorkItemRepository;
  itemThreadRepository: ItemThreadRepository;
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

export const traceabilityRoutes: FastifyPluginAsync<
  TraceabilityRoutesOptions
> = async (app, options) => {
  const { workspaceService, workItemRepository, itemThreadRepository } =
    options;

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
};
