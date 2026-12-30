import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

import { AccountError, signedOut } from "../account/account.errors.js";
import type { UserRepository } from "../auth/repositories/user.repository.js";
import {
  cleanName,
  isRegistered,
  mayReceiveCodes,
  receiverOf,
  shortName,
  type AssistantClient,
} from "./clients.js";
import type { Connection, ConnectionRepository } from "./connection.repository.js";
import { ConnectionTokens } from "./tokens.js";

export const MAX_CONNECTIONS_PER_PERSON = 20;

const MINUTE = 60_000;
const CODE_LASTS_MS = 5 * MINUTE;
export const ACCESS_LASTS_SECONDS = 60 * 60;
/** Counted from the last renewal, so only an assistant nobody uses runs out. */
const UNUSED_LASTS_MS = 90 * 24 * 60 * MINUTE;
/** Two windows of the same assistant may renew at the same moment. */
const RENEWED_TOGETHER_MS = MINUTE;
const USED_AGAIN_AFTER_MS = 5 * MINUTE;

const hash = (text: string): string => createHash("sha256").update(text).digest("base64url");

const matches = (one: string, other: string): boolean =>
  one.length === other.length && timingSafeEqual(Buffer.from(one), Buffer.from(other));

/** An answer in the words of the protocol (RFC 6749), for the program that asks. */
export class OAuthError extends Error {
  constructor(
    readonly code:
      | "invalid_request"
      | "invalid_client"
      | "invalid_grant"
      | "invalid_target"
      | "invalid_redirect_uri"
      | "unsupported_grant_type",
    message: string,
  ) {
    super(message);
    this.name = "OAuthError";
  }
}

/** What the assistant put in the address it opened in the browser. */
export interface AuthorizationRequest {
  response_type: string;
  client_id: string;
  redirect_uri: string;
  code_challenge: string;
  code_challenge_method: string;
  state: string;
  resource: string;
}

export interface IssuedTokens {
  access_token: string;
  token_type: "Bearer";
  expires_in: number;
  refresh_token: string;
}

/** Whom an assistant acts for, and where. */
export interface ConnectionHolder {
  userId: string;
  workspaceId: string;
  /** What others read beside the person's name, such as "Claude Code". */
  assistantName: string | null;
}

export interface ConnectionServiceDependencies {
  connections: ConnectionRepository;
  users: Pick<UserRepository, "findById">;
  isDemoEmail: (email: string) => boolean;
  masterSecret: string;
  /** Such as "https://devforge.example". Configured, never taken from a request. */
  origin: string;
  now?: () => number;
}

/**
 * Lets an assistant in after a person signed in and said "Allow" (OAuth 2.1 with
 * PKCE). Every assistant acts for one person in one workspace, only through /mcp.
 */
export class ConnectionService {
  readonly origin: string;
  /** The address assistants connect to, which is also what their tokens are for. */
  readonly resource: string;
  private readonly tokens: ConnectionTokens;
  private readonly now: () => number;

  constructor(private readonly dependencies: ConnectionServiceDependencies) {
    this.origin = dependencies.origin;
    this.resource = `${dependencies.origin}/mcp`;
    this.tokens = new ConnectionTokens(dependencies.masterSecret, this.resource);
    this.now = dependencies.now ?? Date.now;
  }

  /** Nothing is stored: the id itself says who it belongs to. */
  register(input: { client_name?: unknown; redirect_uris?: unknown }): {
    clientId: string;
    client: AssistantClient;
  } {
    const asked = Array.isArray(input.redirect_uris) ? input.redirect_uris.slice(0, 10) : [];
    const redirectUris = asked.filter(
      (address): address is string => typeof address === "string" && mayReceiveCodes(address),
    );
    if (redirectUris.length === 0) {
      throw new OAuthError(
        "invalid_redirect_uri",
        "Only Claude and programs on the person's own computer can connect.",
      );
    }
    const client = { name: cleanName(input.client_name), redirectUris };
    // The random part tells two computers with the same program apart.
    const clientId = this.tokens.writeClient({ ...client, id: randomBytes(9).toString("base64url") });
    return { clientId, client };
  }

  /** What the person is asked. Throws when the request cannot be trusted or read. */
  async describe(
    userId: string,
    request: AuthorizationRequest,
  ): Promise<{
    clientName: string;
    /** What the others in the workspace will read. */
    shownAs: string;
    receiver: string;
    declineTo: string;
    isDemo: boolean;
  }> {
    const client = this.checkRequest(request);
    const user = await this.dependencies.users.findById(userId);
    if (!user) throw signedOut();
    return {
      clientName: client.name,
      shownAs: shortName(client.name) ?? "an assistant",
      receiver: receiverOf(request.redirect_uri),
      declineTo: this.answer(request, { error: "access_denied" }),
      isDemo: this.dependencies.isDemoEmail(user.email),
    };
  }

  /** The person said "Allow". Returns where the browser takes the answer. */
  async approve(
    who: { userId: string; sessionId: string; workspaceId: string },
    request: AuthorizationRequest,
  ): Promise<string> {
    const client = this.checkRequest(request);
    const user = await this.dependencies.users.findById(who.userId);
    if (!user) throw signedOut();
    if (this.dependencies.isDemoEmail(user.email)) {
      throw new AccountError("DEMO_ACCOUNT", 403, "A demo account cannot be connected.");
    }

    const created = await this.dependencies.connections.create(
      {
        ...who,
        clientName: client.name,
        clientHash: hash(request.client_id),
        redirectUri: request.redirect_uri,
        codeChallenge: request.code_challenge,
        expiresAt: new Date(this.now() + CODE_LASTS_MS),
      },
      MAX_CONNECTIONS_PER_PERSON,
    );
    if (created === "SIGNED_OUT") throw signedOut();
    if (created === "NOT_A_MEMBER") {
      throw new AccountError("WORKSPACE_NOT_FOUND", 404, "Workspace not found.");
    }
    if (created === "TOO_MANY") {
      throw new AccountError(
        "TOO_MANY_CONNECTIONS",
        409,
        `You can have ${MAX_CONNECTIONS_PER_PERSON} connections. Remove one you no longer use first.`,
      );
    }
    const claims = { connectionId: created.id, generation: 0, expiresAt: 0 };
    return this.answer(request, { code: this.tokens.write("code", claims) });
  }

  async exchangeCode(input: {
    code: string;
    clientId: string;
    redirectUri: string;
    codeVerifier: string;
    resource: string;
  }): Promise<IssuedTokens> {
    this.checkResource(input.resource);
    const refuse = () => new OAuthError("invalid_grant", "This code is not valid. Sign in again.");
    const claims = this.tokens.read("code", input.code);
    const connection = claims && (await this.dependencies.connections.find(claims.connectionId));
    if (
      !connection ||
      !matches(connection.clientHash, hash(input.clientId)) ||
      connection.redirectUri !== input.redirectUri ||
      !matches(connection.codeChallenge, hash(input.codeVerifier))
    ) {
      throw refuse();
    }

    const now = this.now();
    const isFirst =
      connection.generation === 0 &&
      (await this.dependencies.connections.renew(
        connection.id,
        0,
        new Date(now),
        new Date(now + UNUSED_LASTS_MS),
      ));
    if (!isFirst) {
      // Expired, or used before: then someone else may hold what it gave.
      await this.dependencies.connections.end(connection.id);
      throw refuse();
    }
    return this.issue(connection.id, 1);
  }

  /**
   * Each renewal retires the refresh token before it. An answer can get lost on the
   * way, as when a sleeping server took too long, and then the assistant still holds
   * the old one. So the old one keeps working until the assistant has used what came
   * after it; both give the same next refresh token. Seen later than that, it is in
   * two hands, and the connection ends for both.
   */
  async refresh(input: {
    refreshToken: string;
    clientId: string;
    resource: string;
  }): Promise<IssuedTokens> {
    this.checkResource(input.resource);
    const refuse = () =>
      new OAuthError("invalid_grant", "This connection has ended. Sign in again.");
    const claims = this.tokens.read("refresh", input.refreshToken);
    let connection = claims && (await this.dependencies.connections.find(claims.connectionId));
    if (!claims || !connection || !matches(connection.clientHash, hash(input.clientId))) {
      throw refuse();
    }

    const now = this.now();
    if (connection.expiresAt.getTime() <= now) throw refuse();
    if (claims.generation === connection.generation) {
      const renewed = await this.dependencies.connections.renew(
        connection.id,
        connection.generation,
        new Date(now),
        new Date(now + UNUSED_LASTS_MS),
      );
      if (renewed) return this.issue(connection.id, claims.generation + 1);
      connection = await this.dependencies.connections.find(connection.id);
      if (!connection) throw refuse();
    }

    const isOneBehind = claims.generation === connection.generation - 1;
    const wasReceived = connection.seenGeneration >= connection.generation;
    const isTogether = now - connection.renewedAt.getTime() < RENEWED_TOGETHER_MS;
    if (isOneBehind && (!wasReceived || isTogether)) {
      return this.issue(connection.id, connection.generation);
    }
    await this.dependencies.connections.end(connection.id);
    throw refuse();
  }

  /** The assistant signs out. Says nothing about tokens it does not know (RFC 7009). */
  async revoke(token: string): Promise<void> {
    const claims = this.tokens.read("refresh", token) ?? this.tokens.read("access", token);
    if (claims) await this.dependencies.connections.end(claims.connectionId);
  }

  async findHolder(token: string): Promise<ConnectionHolder | null> {
    const claims = this.tokens.read("access", token);
    const now = this.now();
    if (!claims || claims.expiresAt * 1000 <= now) return null;

    const connection = await this.dependencies.connections.find(claims.connectionId);
    if (!connection) return null;

    const { id, userId, workspaceId, clientName, seenGeneration, lastUsedAt } = connection;
    if (
      claims.generation > seenGeneration ||
      !lastUsedAt ||
      now - lastUsedAt.getTime() > USED_AGAIN_AFTER_MS
    ) {
      await this.dependencies.connections.noteUse(id, claims.generation, new Date(now));
    }
    return { userId, workspaceId, assistantName: shortName(clientName) };
  }

  list(userId: string): Promise<Connection[]> {
    return this.dependencies.connections.listForUser(userId);
  }

  async end(userId: string, id: string): Promise<void> {
    if (!(await this.dependencies.connections.endForUser(userId, id))) {
      throw new AccountError("CONNECTION_NOT_FOUND", 404, "This connection does not exist any more.");
    }
  }

  private issue(connectionId: string, generation: number): IssuedTokens {
    const expiresAt = Math.floor(this.now() / 1000) + ACCESS_LASTS_SECONDS;
    return {
      access_token: this.tokens.write("access", { connectionId, generation, expiresAt }),
      token_type: "Bearer",
      expires_in: ACCESS_LASTS_SECONDS,
      refresh_token: this.tokens.write("refresh", { connectionId, generation, expiresAt: 0 }),
    };
  }

  /**
   * An unknown assistant or address is refused here, on the page: sending the
   * browser there with an error would make DevForge a way to reach any site.
   */
  private checkRequest(request: AuthorizationRequest): AssistantClient {
    const client = this.tokens.readClient(request.client_id) as AssistantClient | null;
    if (!client) {
      throw new OAuthError("invalid_client", "DevForge does not know this assistant.");
    }
    if (!isRegistered(client, request.redirect_uri)) {
      throw new OAuthError("invalid_redirect_uri", "The answer would go to an unknown address.");
    }
    if (
      request.response_type !== "code" ||
      request.code_challenge_method !== "S256" ||
      !/^[A-Za-z0-9_-]{43}$/.test(request.code_challenge)
    ) {
      throw new OAuthError("invalid_request", "The assistant asked in a way DevForge does not support.");
    }
    this.checkResource(request.resource);
    return client;
  }

  /** Older assistants leave it out, and there is only one thing to ask for. */
  private checkResource(resource: string): void {
    if (resource && resource.replace(/\/$/, "") !== this.resource) {
      throw new OAuthError("invalid_target", "This is not the address of this DevForge.");
    }
  }

  private answer(request: AuthorizationRequest, answer: Record<string, string>): string {
    const url = new URL(request.redirect_uri);
    for (const [name, value] of Object.entries(answer)) url.searchParams.set(name, value);
    if (request.state) url.searchParams.set("state", request.state);
    // Tells the assistant which server answered (RFC 9207).
    url.searchParams.set("iss", this.origin);
    return url.href;
  }
}
