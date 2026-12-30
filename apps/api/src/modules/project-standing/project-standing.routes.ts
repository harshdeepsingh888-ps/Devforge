import type { FastifyPluginAsync } from "fastify";

import { createWorkspaceTenantGuard } from "../workspaces/plugins/workspace-tenant.plugin.js";
import type { WorkspaceService } from "../workspaces/services/workspace.service.js";
import type { ProjectStandingService } from "./project-standing.service.js";

export interface ProjectStandingRoutesOptions {
  workspaceService: WorkspaceService;
  projectStandingService: ProjectStandingService;
}

const text = { type: "string" } as const;

export const projectStandingRoutes: FastifyPluginAsync<ProjectStandingRoutesOptions> = async (
  app,
  { workspaceService, projectStandingService },
) => {
  app.addHook("preHandler", createWorkspaceTenantGuard(workspaceService));

  app.get<{ Params: { workspaceId: string; projectId: string } }>(
    "/projects/:projectId/standing",
    {
      schema: {
        tags: ["Projects"],
        summary: "See where a project stands",
        description:
          "What is in progress with its last note and commit, what comes next, what happened last, and the decisions. Only commits that name one of the project's items are known to belong to it.",
        params: {
          type: "object",
          required: ["workspaceId", "projectId"],
          properties: { workspaceId: text, projectId: text },
        },
        response: {
          200: {
            type: "object",
            properties: { data: { type: "object", additionalProperties: true } },
          },
        },
      },
    },
    async (request, reply) => {
      const { workspaceId, projectId } = request.params;
      const standing = await projectStandingService.describe(workspaceId, projectId);
      if (!standing) {
        return reply
          .code(404)
          .send({ error: "PROJECT_NOT_FOUND", message: "Project not found." });
      }
      return { data: standing };
    },
  );
};
