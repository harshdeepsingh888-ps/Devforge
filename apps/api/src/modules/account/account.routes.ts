import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";

import { requireAuth } from "../auth/guards/require-auth.guard.js";
import { AccountError } from "./account.errors.js";
import type { AccountService } from "./account.service.js";

export interface AccountRoutesOptions {
  accountService: AccountService;
}

/** Password changes one account may try, right or wrong, in PASSWORD_WINDOW. */
export const MAX_PASSWORD_ATTEMPTS = 5;
const PASSWORD_WINDOW = "15 minutes";

const accountResponse = {
  type: "object",
  properties: {
    data: {
      type: "object",
      properties: {
        id: { type: "string" },
        email: { type: "string" },
        displayName: { type: "string" },
        createdAt: { type: "string" },
        isDemo: { type: "boolean" },
      },
    },
  },
} as const;

const security = [{ bearerAuth: [] }];

function sendAccountError(error: unknown, request: FastifyRequest, reply: FastifyReply) {
  if (!(error instanceof AccountError)) throw error;
  return reply.code(error.statusCode).send({
    error: error.code,
    message: error.message,
    requestId: request.id,
  });
}

/** The signed-in person's own account. No route here takes a user id. */
export const accountRoutes: FastifyPluginAsync<AccountRoutesOptions> = async (
  app,
  { accountService },
) => {
  app.addHook("preHandler", requireAuth);

  app.get(
    "/",
    {
      schema: {
        tags: ["Account"],
        summary: "Read your account",
        security,
        response: { 200: accountResponse },
      },
    },
    async (request, reply) => {
      try {
        return reply.send({ data: await accountService.get(request.auth!.userId) });
      } catch (error) {
        return sendAccountError(error, request, reply);
      }
    },
  );

  app.patch<{ Body: { displayName: string } }>(
    "/",
    {
      schema: {
        tags: ["Account"],
        summary: "Change your name",
        security,
        body: {
          type: "object",
          additionalProperties: false,
          required: ["displayName"],
          properties: {
            displayName: { type: "string", minLength: 1, maxLength: 80, pattern: "\\S" },
          },
        },
        response: { 200: accountResponse },
      },
    },
    async (request, reply) => {
      try {
        const account = await accountService.rename(
          request.auth!.userId,
          request.body.displayName,
        );
        return reply.send({ data: account });
      } catch (error) {
        return sendAccountError(error, request, reply);
      }
    },
  );

  app.post<{ Body: { currentPassword: string; newPassword: string } }>(
    "/password",
    {
      // Counted per account, so guessing from many addresses does not help. That
      // needs the signed-in user, which is known by preHandler. The counter needs
      // the rate-limit plugin in an enclosing scope, which app.ts registers first.
      config: {
        rateLimit: {
          max: MAX_PASSWORD_ATTEMPTS,
          timeWindow: PASSWORD_WINDOW,
          hook: "preHandler",
          keyGenerator: (request: FastifyRequest) =>
            `password:${request.auth?.userId ?? request.ip}`,
        },
      },
      schema: {
        tags: ["Account"],
        summary: "Change your password",
        description:
          "Ends every other session of the account. The one that asks stays signed in.",
        security,
        body: {
          type: "object",
          additionalProperties: false,
          required: ["currentPassword", "newPassword"],
          properties: {
            currentPassword: { type: "string", minLength: 1, maxLength: 128 },
            newPassword: { type: "string", minLength: 8, maxLength: 128 },
          },
        },
        response: {
          200: {
            type: "object",
            properties: {
              data: {
                type: "object",
                properties: { endedSessions: { type: "integer" } },
              },
            },
          },
        },
      },
    },
    async (request, reply) => {
      const { userId, sessionId } = request.auth!;
      try {
        const endedSessions = await accountService.changePassword({
          userId,
          sessionId,
          ...request.body,
        });
        return reply.send({ data: { endedSessions } });
      } catch (error) {
        return sendAccountError(error, request, reply);
      }
    },
  );
};
