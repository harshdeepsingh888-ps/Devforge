import { createMcpHandler } from "@modelcontextprotocol/server";
import type { FastifyPluginAsync, FastifyRequest } from "fastify";

import type { KnownAssistants } from "../../http/request-limits.js";
import type { AccessKeyService } from "../access-keys/access-key.service.js";
import type { ConnectionService } from "../connections/connection.service.js";
import { createMcpServer } from "./mcp-server.js";
import { WorkspaceAssistant, type AssistantDependencies } from "./workspace-assistant.js";

/** Room for a full list of new items with descriptions; the rest of the API takes 16 KiB. */
export const MCP_BODY_LIMIT_BYTES = 256 * 1024;

export interface McpRoutesOptions extends AssistantDependencies {
  accessKeyService: Pick<AccessKeyService, "findHolder">;
  /** Told whom a token acts for, so that its requests are counted for that person. */
  knownAssistants: Pick<KnownAssistants, "remember" | "forget">;
  /** Without it nobody can sign in here, only bring a key. */
  connectionService?: Pick<ConnectionService, "findHolder" | "origin"> | undefined;
}

function bearerToken(request: FastifyRequest): string {
  const [scheme, token] = (request.headers.authorization ?? "").split(" ");
  return scheme?.toLowerCase() === "bearer" ? (token ?? "") : "";
}

/**
 * The address assistants such as Claude connect to (Model Context Protocol). What
 * an assistant got from "Allow", or an access key, decides whom a request acts for and
 * in which workspace. A person's own sign-in does not work here, just as neither of
 * those works in the rest of the API.
 */
export const mcpRoutes: FastifyPluginAsync<McpRoutesOptions> = async (
  app,
  { accessKeyService, connectionService, knownAssistants, ...dependencies },
) => {
  /** Tells an assistant where it can sign in. */
  const challenge = (hadToken: boolean): string =>
    [
      hadToken && 'error="invalid_token"',
      connectionService &&
        `resource_metadata="${connectionService.origin}/.well-known/oauth-protected-resource/mcp"`,
    ]
      .filter(Boolean)
      .join(", ");

  app.route({
    // The protocol answers GET and DELETE itself, with 405.
    method: ["GET", "POST", "DELETE"],
    url: "/mcp",
    bodyLimit: MCP_BODY_LIMIT_BYTES,
    schema: { hide: true },
    handler: async (request, reply) => {
      // Assistants are programs, not web pages. The protocol asks servers to refuse
      // foreign pages; no page of ours calls this either.
      if (request.headers.origin !== undefined) {
        return reply.code(403).send({
          error: "FORBIDDEN",
          message: "This address is not for web pages.",
          requestId: request.id,
        });
      }

      const token = bearerToken(request);
      const holder =
        (await connectionService?.findHolder(token)) ??
        (await accessKeyService.findHolder(token));
      if (!holder) {
        knownAssistants.forget(token);
        return reply.code(401).header("www-authenticate", `Bearer ${challenge(token !== "")}`.trim()).send({
          error: "UNAUTHORIZED",
          message: "Sign in to DevForge, or use an access key that has not been deleted.",
          requestId: request.id,
        });
      }

      knownAssistants.remember(token, holder.userId);

      const onFault = (error: unknown) =>
        request.log.error({ err: error, requestId: request.id }, "MCP request error");
      const handler = createMcpHandler(
        async () =>
          createMcpServer(await WorkspaceAssistant.open(dependencies, holder), onFault),
        {
          onerror: onFault,
          responseMode: "json",
          // Nothing here ever announces a change, so nobody needs to hold a
          // connection open to wait for one.
          maxSubscriptions: 0,
        },
      );

      const headers = new Headers();
      for (const [name, value] of Object.entries(request.headers)) {
        // The key has done its work and goes no further.
        if (typeof value === "string" && name !== "authorization") headers.set(name, value);
      }
      const response = await handler.fetch(
        new Request("http://devforge.invalid/mcp", {
          method: request.method,
          headers,
          ...(request.method === "POST" && { body: JSON.stringify(request.body) }),
        }),
        { parsedBody: request.body },
      );
      return reply.header("cache-control", "no-store").send(response);
    },
  });
};
