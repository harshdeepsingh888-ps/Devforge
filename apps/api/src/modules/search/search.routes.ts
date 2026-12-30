import type { FastifyPluginAsync } from "fastify";

import { createWorkspaceTenantGuard } from "../workspaces/plugins/workspace-tenant.plugin.js";
import type { WorkspaceService } from "../workspaces/services/workspace.service.js";
import {
  SEARCH_LIMIT,
  SEARCH_TEXT_MAX,
  SEARCH_TEXT_MIN,
  type SearchRepository,
} from "./search.repository.js";

export interface SearchRoutesOptions {
  workspaceService: WorkspaceService;
  searchRepository: SearchRepository;
}

export const searchRoutes: FastifyPluginAsync<SearchRoutesOptions> = async (
  app,
  { workspaceService, searchRepository },
) => {
  app.addHook("preHandler", createWorkspaceTenantGuard(workspaceService));

  app.get<{ Params: { workspaceId: string }; Querystring: { text: string } }>(
    "/search",
    {
      schema: {
        tags: ["Workspaces"],
        summary: "Search everything that was written",
        description: `Items, comments, notes on projects, commits and decisions of the workspace that have every word in them, at most ${SEARCH_LIMIT} of each. An item key or the start of a commit's hash is found too.`,
        params: {
          type: "object",
          required: ["workspaceId"],
          properties: { workspaceId: { type: "string" } },
        },
        querystring: {
          type: "object",
          required: ["text"],
          additionalProperties: false,
          properties: {
            text: {
              type: "string",
              minLength: SEARCH_TEXT_MIN,
              maxLength: SEARCH_TEXT_MAX,
              pattern: "\\S",
            },
          },
        },
        response: {
          200: {
            type: "object",
            properties: { data: { type: "object", additionalProperties: true } },
          },
        },
      },
    },
    async (request) => ({
      data: await searchRepository.search(request.params.workspaceId, request.query.text),
    }),
  );
};
