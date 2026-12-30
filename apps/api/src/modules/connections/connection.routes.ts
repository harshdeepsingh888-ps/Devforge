import type { FastifyPluginAsync } from "fastify";

import { sendAccountError } from "../account/account.errors.js";
import { requireAuth } from "../auth/guards/require-auth.guard.js";
import type { ConnectionService } from "./connection.service.js";

export interface ConnectionRoutesOptions {
  connectionService: ConnectionService;
}

const security = [{ bearerAuth: [] }];

/** The assistants you let in. */
export const connectionRoutes: FastifyPluginAsync<ConnectionRoutesOptions> = async (
  app,
  { connectionService },
) => {
  app.addHook("preHandler", requireAuth);

  app.get(
    "/",
    {
      schema: {
        tags: ["Account"],
        summary: "List the assistants you connected",
        security,
        response: {
          200: {
            type: "object",
            properties: {
              data: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    id: { type: "string" },
                    workspaceId: { type: "string" },
                    workspaceName: { type: "string" },
                    clientName: { type: "string" },
                    lastUsedAt: { type: "string", nullable: true },
                    createdAt: { type: "string" },
                  },
                },
              },
            },
          },
        },
      },
    },
    async (request) => ({ data: await connectionService.list(request.auth!.userId) }),
  );

  app.delete<{ Params: { connectionId: string } }>(
    "/:connectionId",
    {
      schema: {
        tags: ["Account"],
        summary: "Disconnect an assistant",
        description: "It stops working at once.",
        security,
        params: {
          type: "object",
          required: ["connectionId"],
          properties: { connectionId: { type: "string", maxLength: 64 } },
        },
      },
    },
    async (request, reply) => {
      try {
        await connectionService.end(request.auth!.userId, request.params.connectionId);
        return reply.code(204).send();
      } catch (error) {
        return sendAccountError(error, request, reply);
      }
    },
  );
};
