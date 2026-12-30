import type { FastifyPluginAsync } from "fastify";

import { sendAccountError } from "../account/account.errors.js";
import { requireAuth } from "../auth/guards/require-auth.guard.js";
import type { AccessKeyService } from "./access-key.service.js";

export interface AccessKeyRoutesOptions {
  accessKeyService: AccessKeyService;
}

const shown = {
  id: { type: "string" },
  workspaceId: { type: "string" },
  workspaceName: { type: "string" },
  name: { type: "string" },
  lastUsedAt: { type: "string", nullable: true },
  createdAt: { type: "string" },
} as const;

const security = [{ bearerAuth: [] }];

/** Your own keys. They need a signed-in person: a key cannot manage keys. */
export const accessKeyRoutes: FastifyPluginAsync<AccessKeyRoutesOptions> = async (
  app,
  { accessKeyService },
) => {
  app.addHook("preHandler", requireAuth);

  app.get(
    "/",
    {
      schema: {
        tags: ["Account"],
        summary: "List your access keys",
        security,
        response: {
          200: {
            type: "object",
            properties: {
              data: { type: "array", items: { type: "object", properties: shown } },
            },
          },
        },
      },
    },
    async (request) => ({ data: await accessKeyService.list(request.auth!.userId) }),
  );

  app.post<{ Body: { workspaceId: string; name: string } }>(
    "/",
    {
      schema: {
        tags: ["Account"],
        summary: "Create an access key",
        description: "The key is in the answer and is never shown again.",
        security,
        body: {
          type: "object",
          additionalProperties: false,
          required: ["workspaceId", "name"],
          properties: {
            workspaceId: { type: "string", minLength: 1, maxLength: 64 },
            name: { type: "string", minLength: 1, maxLength: 60, pattern: "\\S" },
          },
        },
        response: {
          201: {
            type: "object",
            properties: {
              data: { type: "object", properties: { ...shown, key: { type: "string" } } },
            },
          },
        },
      },
    },
    async (request, reply) => {
      const { userId, sessionId } = request.auth!;
      try {
        const data = await accessKeyService.create({ userId, sessionId, ...request.body });
        return reply.code(201).header("cache-control", "no-store").send({ data });
      } catch (error) {
        return sendAccountError(error, request, reply);
      }
    },
  );

  app.delete<{ Params: { keyId: string } }>(
    "/:keyId",
    {
      schema: {
        tags: ["Account"],
        summary: "Delete an access key",
        description: "Whatever uses the key stops working at once.",
        security,
        params: {
          type: "object",
          required: ["keyId"],
          properties: { keyId: { type: "string", maxLength: 64 } },
        },
      },
    },
    async (request, reply) => {
      try {
        await accessKeyService.delete(request.auth!.userId, request.params.keyId);
        return reply.code(204).send();
      } catch (error) {
        return sendAccountError(error, request, reply);
      }
    },
  );
};
