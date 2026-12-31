import { createHash } from "node:crypto";

import rateLimit from "@fastify/rate-limit";
import type { FastifyInstance, FastifyRequest } from "fastify";

import type { AccessTokenService } from "../modules/auth/security/jwt.service.js";

/** Whoever is not signed in, for each address. */
export const MAX_PER_ADDRESS = 100;
/** Each signed-in person, and as many for their assistants. A team in one office shares an address, but not this. */
export const MAX_PER_PERSON = 300;
/**
 * Everybody signed in from one address. Demos and accounts cost nothing, so without this
 * one address could make itself as many counts as it likes.
 */
export const MAX_SIGNED_IN_PER_ADDRESS = 600;

const WINDOW = "1 minute";

const REMEMBERED_FOR_MS = 10 * 60_000;
const REMEMBERED_AT_MOST = 1000;

/**
 * Whose assistant a token belongs to, once the database said so. Counting comes before
 * that, so the first request of a token is counted by address and later ones by person.
 * It decides about nothing else: a deleted key is still refused by the route.
 */
export class KnownAssistants {
  private readonly known = new Map<string, { userId: string; until: number }>();

  constructor(private readonly now: () => number = Date.now) {}

  remember(token: string, userId: string): void {
    const key = digest(token);
    // Put last again, so that the one unused for longest makes room.
    this.known.delete(key);
    this.known.set(key, { userId, until: this.now() + REMEMBERED_FOR_MS });
    if (this.known.size > REMEMBERED_AT_MOST) this.known.delete(this.known.keys().next().value!);
  }

  /** Requests with a deleted key do not count for the person who had it. */
  forget(token: string): void {
    this.known.delete(digest(token));
  }

  userOf(token: string): string | null {
    const found = this.known.get(digest(token));
    return found && found.until > this.now() ? found.userId : null;
  }
}

const digest = (token: string): string => createHash("sha256").update(token).digest("base64url");

class TooManyRequestsError extends Error {
  readonly statusCode = 429;
}

/**
 * Counts requests a minute. Must be registered before the routes it counts. A token only
 * counts when it is genuine; anything else in its place is counted by address, so making
 * up tokens opens no new count.
 */
export async function registerRequestLimits(
  app: FastifyInstance,
  accessTokens: AccessTokenService,
  assistants: Pick<KnownAssistants, "userOf">,
): Promise<void> {
  /** What to count a request under. */
  const people = new WeakMap<FastifyRequest, string>();

  await app.register(rateLimit, {
    global: true,
    timeWindow: WINDOW,
    max: (request: FastifyRequest) => (people.has(request) ? MAX_PER_PERSON : MAX_PER_ADDRESS),
    keyGenerator: (request: FastifyRequest) => people.get(request) ?? request.ip,
  });
  const countSignedIn = app.createRateLimit({
    max: MAX_SIGNED_IN_PER_ADDRESS,
    timeWindow: WINDOW,
    keyGenerator: (request: FastifyRequest) => request.ip,
  });

  // Runs before the count itself, which the plugin adds to each route.
  app.addHook("onRequest", async (request, reply) => {
    if (isCountedByAddress(request)) return;
    const token = bearerToken(request);
    if (!token) return;
    const person = await signedInUser(token, accessTokens);
    const assistantOf = person ? null : assistants.userOf(token);
    if (!person && !assistantOf) return;

    const all = await countSignedIn(request);
    if (!all.isAllowed && all.isExceeded) {
      reply.header("retry-after", all.ttlInSeconds);
      throw new TooManyRequestsError("Too many requests from one address.");
    }
    people.set(request, person ? `person:${person}` : `assistant:${assistantOf}`);
  });
}

/** Signing in and what has a limit of its own: being somebody must not lift those. */
function isCountedByAddress({ routeOptions }: FastifyRequest): boolean {
  return Boolean(routeOptions.config?.rateLimit) || Boolean(routeOptions.url?.startsWith("/api/auth/"));
}

function bearerToken({ headers }: FastifyRequest): string | null {
  const [scheme, token] = (headers.authorization ?? "").split(" ");
  return scheme?.toLowerCase() === "bearer" && token ? token : null;
}

async function signedInUser(token: string, accessTokens: AccessTokenService): Promise<string | null> {
  try {
    return (await accessTokens.verify(token)).userId;
  } catch {
    // Not genuine or run out. The route itself answers what that means.
    return null;
  }
}
