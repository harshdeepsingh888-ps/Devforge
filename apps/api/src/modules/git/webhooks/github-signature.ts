import { createHmac, hkdfSync, timingSafeEqual } from "node:crypto";

/**
 * The secret one repository's GitHub webhook signs with. It is worked out from
 * the server's own signing secret and the repository's id, so it can be shown
 * again when needed but never sits in the database or in a backup of it.
 *
 * Changing the server's signing secret therefore changes every webhook secret.
 */
export function deriveWebhookSecret(
  masterSecret: string,
  repositoryId: string,
): string {
  return Buffer.from(
    hkdfSync(
      "sha256",
      masterSecret,
      "",
      `devforge:github-webhook:v1:${repositoryId}`,
      32,
    ),
  ).toString("hex");
}

/**
 * Checks GitHub's X-Hub-Signature-256 header. `body` has to be the bytes as they
 * arrived: JSON that was parsed and written out again does not match.
 */
export function isValidGithubSignature(
  secret: string,
  body: Buffer,
  header: string | string[] | undefined,
): boolean {
  if (typeof header !== "string") return false;

  const expected = Buffer.from(
    `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`,
  );
  const received = Buffer.from(header);

  return (
    received.length === expected.length && timingSafeEqual(received, expected)
  );
}
