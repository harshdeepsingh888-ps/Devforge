import type { FastifyReply, FastifyRequest } from "fastify";

export class AccountError extends Error {
  constructor(
    readonly code: string,
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = "AccountError";
  }
}

export function sendAccountError(
  error: unknown,
  request: FastifyRequest,
  reply: FastifyReply,
) {
  if (!(error instanceof AccountError)) throw error;
  return reply.code(error.statusCode).send({
    error: error.code,
    message: error.message,
    requestId: request.id,
  });
}

/** The account or the session behind a still valid access token is gone. */
export const signedOut = () =>
  new AccountError("UNAUTHORIZED", 401, "You are signed out. Please sign in again.");

// Not a 401: the web app takes that as an expired sign-in and would sign out.
export const wrongPassword = () =>
  new AccountError("WRONG_PASSWORD", 400, "Your current password is not right.");

export const samePassword = () =>
  new AccountError("SAME_PASSWORD", 400, "The new password is the same as the current one.");

export const notInDemo = () =>
  new AccountError("DEMO_ACCOUNT", 403, "A demo account has no password to change.");
