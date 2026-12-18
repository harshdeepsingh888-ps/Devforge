import { ApiError } from "./api-client.ts";

/**
 * What to tell a visitor whose "Try the demo" click did not work. The server
 * words its own demo refusals readably, so those are shown as they are; every
 * other failure gets a message written here, because a bare status line like
 * "The request could not be processed." tells nobody what to do next.
 */
export function demoErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (
      error.errorType === "DEMO_RATE_LIMITED" ||
      error.errorType === "DEMO_UNAVAILABLE"
    ) {
      return error.message;
    }

    if (error.statusCode === 404) {
      return "The demo is switched off right now. You can still create a workspace.";
    }

    if (error.statusCode === 429) {
      return "You have started a few demos already. Please try again in an hour, or create a workspace.";
    }

    if (error.statusCode === 503) {
      return "The server is not ready yet. Please try again in a moment.";
    }

    return "The demo could not be started. Please try again, or create a workspace.";
  }

  // fetch rejects with a TypeError when the network or the server is out of reach.
  return "DevForge could not be reached. Check your connection and try again.";
}
