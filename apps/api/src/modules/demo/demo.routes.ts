import type { FastifyPluginAsync } from "fastify";

import {
  DemoRateLimitedError,
  DemoUnavailableError,
} from "./demo.errors.js";
import type { DemoService } from "./demo.service.js";

export interface DemoRoutesOptions {
  demoService: Pick<DemoService, "start">;
  /**
   * Demos one client address may start per hour. Kept in memory, so it starts
   * again from zero whenever the free instance restarts; the database-backed
   * caps in the service are the limit that always holds.
   */
  maxPerAddressPerHour?: number;
}

const errorResponseSchema = {
  type: "object",
  additionalProperties: false,
  required: ["error", "message", "requestId"],
  properties: {
    error: { type: "string" },
    message: { type: "string" },
    requestId: { type: "string" },
  },
} as const;

const startDemoSchema = {
  tags: ["Demo"],
  summary: "Start a throwaway demo",
  description:
    "Creates a made-up account with a filled-in workspace and signs it in, so the app can be tried without registering. The account and everything in it are deleted a day later.",
  response: {
    201: {
      type: "object",
      additionalProperties: false,
      required: [
        "user",
        "accessToken",
        "refreshToken",
        "workspaceId",
        "projectId",
      ],
      properties: {
        user: {
          type: "object",
          additionalProperties: false,
          required: [
            "id",
            "email",
            "displayName",
            "avatarUrl",
            "createdAt",
            "updatedAt",
          ],
          properties: {
            id: { type: "string" },
            email: { type: "string" },
            displayName: { type: "string" },
            avatarUrl: { anyOf: [{ type: "string" }, { type: "null" }] },
            createdAt: { type: "string", format: "date-time" },
            updatedAt: { type: "string", format: "date-time" },
          },
        },
        accessToken: { type: "string" },
        refreshToken: { type: "string" },
        workspaceId: { type: "string" },
        projectId: { type: "string" },
      },
    },
    429: errorResponseSchema,
    503: errorResponseSchema,
  },
} as const;

export const demoRoutes: FastifyPluginAsync<DemoRoutesOptions> = async (
  app,
  options,
) => {
  app.post(
    "/sessions",
    {
      schema: startDemoSchema,
      // Needs the rate-limit plugin to be registered in an enclosing scope,
      // which app.ts does before it registers these routes.
      config: {
        rateLimit: {
          max: options.maxPerAddressPerHour ?? 5,
          timeWindow: "1 hour",
        },
      },
    },
    async (request, reply) => {
      try {
        const session = await options.demoService.start();

        return reply.code(201).send(session);
      } catch (error) {
        if (error instanceof DemoRateLimitedError) {
          return reply.code(429).send({
            error: error.code,
            message: error.message,
            requestId: request.id,
          });
        }

        if (error instanceof DemoUnavailableError) {
          return reply.code(503).send({
            error: error.code,
            message: error.message,
            requestId: request.id,
          });
        }

        throw error;
      }
    },
  );
};
