import { createHash } from "node:crypto";

/**
 * Stands for one exact description. Whoever edits it sends back the version they
 * read, which is shorter than the text itself.
 */
export const versionOfDescription = (description: string | null): string =>
  createHash("sha256")
    .update(description ?? "")
    .digest("base64url")
    .slice(0, 16);
