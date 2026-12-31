import rateLimit from "@fastify/rate-limit";
import type { FastifyInstance, FastifyRequest } from "fastify";

import type { AccessTokenService } from "../modules/auth/security/jwt.service.js";

/** Whoever is not signed in, and an assistant with a key, for each address. */
export const MAX_PER_ADDRESS = 100;
/** Each signed-in person. A team in one office shares an address, but not this. */
export const MAX_PER_PERSON = 300;
/**
 * Everybody signed in from one address. Demos and accounts cost nothing, so without this
 * one address could make itself as many counts as it likes.
 */
export const MAX_SIGNED_IN_PER_ADDRESS = 600;

const WINDOW = "1 minute";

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
): Promise<void> {
  const people = new WeakMap<FastifyRequest, string>();

  await app.register(rateLimit, {
    global: true,
    timeWindow: WINDOW,
    max: (request: FastifyRequest) => (people.has(request) ? MAX_PER_PERSON : MAX_PER_ADDRESS),
    keyGenerator: (request: FastifyRequest) => {
      const userId = people.get(request);
      return userId ? `person:${userId}` : request.ip;
    },
  });
  const countSignedIn = app.createRateLimit({
    max: MAX_SIGNED_IN_PER_ADDRESS,
    timeWindow: WINDOW,
    keyGenerator: (request: FastifyRequest) => request.ip,
  });

  // Runs before the count itself, which the plugin adds to each route.
  app.addHook("onRequest", async (request, reply) => {
    if (isCountedByAddress(request)) return;
    const userId = await signedInUser(request, accessTokens);
    if (!userId) return;

    const all = await countSignedIn(request);
    if (!all.isAllowed && all.isExceeded) {
      reply.header("retry-after", all.ttlInSeconds);
      throw new TooManyRequestsError("Too many requests from one address.");
    }
    people.set(request, userId);
  });
}

/** Signing in and what has a limit of its own: being somebody must not lift those. */
function isCountedByAddress({ routeOptions }: FastifyRequest): boolean {
  return Boolean(routeOptions.config?.rateLimit) || Boolean(routeOptions.url?.startsWith("/api/auth/"));
}

async function signedInUser(
  request: FastifyRequest,
  accessTokens: AccessTokenService,
): Promise<string | null> {
  const [scheme, token] = (request.headers.authorization ?? "").split(" ");
  if (scheme?.toLowerCase() !== "bearer" || !token) return null;
  try {
    return (await accessTokens.verify(token)).userId;
  } catch {
    // Not genuine or run out. The route itself answers what that means.
    return null;
  }
}
