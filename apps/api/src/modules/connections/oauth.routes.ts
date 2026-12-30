import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";

import { sendAccountError } from "../account/account.errors.js";
import { requireAuth } from "../auth/guards/require-auth.guard.js";
import {
  OAuthError,
  type AuthorizationRequest,
  type ConnectionService,
} from "./connection.service.js";

export interface OAuthRoutesOptions {
  connectionService: ConnectionService;
}

type Fields = Record<string, unknown>;

const text = (body: unknown, name: string): string => {
  const value = (body as Fields | null | undefined)?.[name];
  return typeof value === "string" ? value : "";
};

const field = (maxLength: number) => ({ type: "string", maxLength }) as const;
const requestProperties = {
  response_type: field(20),
  client_id: field(6000),
  redirect_uri: field(300),
  code_challenge: field(128),
  code_challenge_method: field(20),
  state: field(4000),
  resource: field(300),
} as const;
const requestSchema = {
  type: "object",
  additionalProperties: false,
  required: Object.keys(requestProperties),
  properties: requestProperties,
} as const;

/** The addresses programs use to find out how to sign in, and to do so. */
export const oauthRoutes: FastifyPluginAsync<OAuthRoutesOptions> = async (
  app,
  { connectionService },
) => {
  const { origin, resource } = connectionService;

  // The token addresses take forms, as the protocol says. Only in this plugin.
  app.addContentTypeParser(
    "application/x-www-form-urlencoded",
    { parseAs: "string" },
    (_request, body, done) => done(null, Object.fromEntries(new URLSearchParams(String(body)))),
  );

  for (const url of [
    "/.well-known/oauth-protected-resource",
    "/.well-known/oauth-protected-resource/mcp",
  ]) {
    app.get(url, { schema: { hide: true } }, async () => ({
      resource,
      resource_name: "DevForge",
      authorization_servers: [origin],
      bearer_methods_supported: ["header"],
    }));
  }

  app.get("/.well-known/oauth-authorization-server", { schema: { hide: true } }, async () => ({
    issuer: origin,
    authorization_endpoint: `${origin}/authorize`,
    token_endpoint: `${origin}/api/oauth/token`,
    registration_endpoint: `${origin}/api/oauth/register`,
    revocation_endpoint: `${origin}/api/oauth/revoke`,
    response_types_supported: ["code"],
    response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    revocation_endpoint_auth_methods_supported: ["none"],
    authorization_response_iss_parameter_supported: true,
  }));

  /** Refusals in the protocol's form. Faults stay faults: they must not look final. */
  const answer = async (
    request: FastifyRequest,
    reply: FastifyReply,
    status: number,
    work: () => unknown,
  ) => {
    reply.header("cache-control", "no-store");
    try {
      return await reply.code(status).send(await work());
    } catch (error) {
      if (!(error instanceof OAuthError)) throw error;
      request.log.warn({ requestId: request.id, reason: error.code }, "Assistant refused");
      return reply.code(400).send({ error: error.code, error_description: error.message });
    }
  };

  app.post("/api/oauth/register", { schema: { hide: true } }, (request, reply) =>
    answer(request, reply, 201, () => {
      const { clientId, client } = connectionService.register((request.body ?? {}) as Fields);
      return {
        client_id: clientId,
        client_name: client.name,
        redirect_uris: client.redirectUris,
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
      };
    }),
  );

  app.post("/api/oauth/token", { schema: { hide: true } }, (request, reply) =>
    answer(request, reply, 200, () => {
      const read = (name: string) => text(request.body, name);
      const shared = { clientId: read("client_id"), resource: read("resource") };
      switch (read("grant_type")) {
        case "authorization_code":
          return connectionService.exchangeCode({
            ...shared,
            code: read("code"),
            redirectUri: read("redirect_uri"),
            codeVerifier: read("code_verifier"),
          });
        case "refresh_token":
          return connectionService.refresh({ ...shared, refreshToken: read("refresh_token") });
        default:
          throw new OAuthError("unsupported_grant_type", "Use a code or a refresh token.");
      }
    }),
  );

  app.post("/api/oauth/revoke", { schema: { hide: true } }, (request, reply) =>
    answer(request, reply, 200, async () => {
      await connectionService.revoke(text(request.body, "token"));
      return {};
    }),
  );

  // For the page that asks the person. It needs their sign-in, which no other
  // website can send along: it is a header, not a cookie.
  const asPerson = async (
    request: FastifyRequest,
    reply: FastifyReply,
    work: () => Promise<unknown>,
  ) => {
    try {
      return await reply.header("cache-control", "no-store").send({ data: await work() });
    } catch (error) {
      if (!(error instanceof OAuthError)) return sendAccountError(error, request, reply);
      return reply.code(400).send({
        error: "ASSISTANT_REFUSED",
        message: error.message,
        requestId: request.id,
      });
    }
  };

  app.post<{ Body: AuthorizationRequest }>(
    "/api/oauth/request",
    { preHandler: requireAuth, schema: { hide: true, body: requestSchema } },
    (request, reply) =>
      asPerson(request, reply, () =>
        connectionService.describe(request.auth!.userId, request.body),
      ),
  );

  app.post<{ Body: { workspaceId: string; request: AuthorizationRequest } }>(
    "/api/oauth/approve",
    {
      preHandler: requireAuth,
      schema: {
        hide: true,
        body: {
          type: "object",
          additionalProperties: false,
          required: ["workspaceId", "request"],
          properties: { workspaceId: field(64), request: requestSchema },
        },
      },
    },
    (request, reply) =>
      asPerson(request, reply, async () => {
        const { userId, sessionId } = request.auth!;
        const { workspaceId, request: asked } = request.body;
        return {
          continueTo: await connectionService.approve({ userId, sessionId, workspaceId }, asked),
        };
      }),
  );
};
