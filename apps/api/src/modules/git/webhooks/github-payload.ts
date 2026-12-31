import type {
  PullRequestState,
  PushedCommit,
  ReportedPullRequest,
  Repository,
} from "../git.types.js";

/** A signed delivery whose content is not what GitHub documents. */
export class GithubPayloadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GithubPayloadError";
  }
}

type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function requiredText(source: JsonObject, field: string): string {
  const value = text(source[field]);
  if (!value) throw new GithubPayloadError(`A commit has no "${field}".`);
  return value;
}

export function parseGithubPayload(body: Buffer): JsonObject {
  let payload: unknown;
  try {
    payload = JSON.parse(body.toString("utf8"));
  } catch {
    throw new GithubPayloadError("The body is not JSON.");
  }
  if (!isObject(payload)) {
    throw new GithubPayloadError("The body is not a JSON object.");
  }
  return payload;
}

/**
 * Whether the delivery is about the repository that was connected. Its external
 * id may be GitHub's numeric id or the "owner/name" people know it by.
 */
export function isAboutRepository(
  payload: JsonObject,
  repository: Repository,
): boolean {
  if (!isObject(payload.repository)) return false;

  const expected = repository.externalId.trim().toLowerCase();
  const { id, full_name: fullName } = payload.repository;

  return (
    (typeof id === "number" && String(id) === expected) ||
    (text(fullName) !== "" && text(fullName).toLowerCase() === expected)
  );
}

/** GitHub allows 256 characters. */
const MAX_TITLE_LENGTH = 300;
const MAX_NUMBER = 2 ** 31 - 1;
const MAX_NAME_LENGTH = 100;
const MAX_ADDRESS_LENGTH = 500;

/** A pull request, the same in a delivery and in GitHub's list of them. */
export function readPullRequest(value: unknown): ReportedPullRequest {
  if (!isObject(value)) {
    throw new GithubPayloadError("The pull request is not an object.");
  }
  const { number } = value;
  if (typeof number !== "number" || !Number.isInteger(number) || number < 1 || number > MAX_NUMBER) {
    throw new GithubPayloadError("The pull request has no usable number.");
  }

  const time = (field: string): string => {
    const at = new Date(text(value[field]));
    if (Number.isNaN(at.getTime())) {
      throw new GithubPayloadError(`The pull request has an unreadable "${field}".`);
    }
    return at.toISOString();
  };
  const isMerged = Boolean(value.merged_at);
  const state: PullRequestState = isMerged
    ? "MERGED"
    : value.state === "closed"
      ? "CLOSED"
      : value.draft === true
        ? "DRAFT"
        : "OPEN";
  const url = text(value.html_url);
  if (!url.startsWith("https://github.com/") || url.length > MAX_ADDRESS_LENGTH) {
    throw new GithubPayloadError("The pull request has no address on GitHub.");
  }

  return {
    number,
    title: text(value.title).slice(0, MAX_TITLE_LENGTH),
    state,
    // The account can be gone.
    authorName: isObject(value.user) ? text(value.user.login).slice(0, MAX_NAME_LENGTH) : "",
    url,
    openedAt: time("created_at"),
    closedAt: isMerged ? time("merged_at") : value.closed_at ? time("closed_at") : null,
    changedAt: time("updated_at"),
    branch: isObject(value.head) ? text(value.head.ref) : "",
    body: text(value.body),
  };
}

/** Whether the push went to the branch finished work ends up on. */
export function isDefaultBranchPush({ ref, repository }: JsonObject): boolean {
  const branch = isObject(repository) ? text(repository.default_branch) : "";
  return branch !== "" && ref === `refs/heads/${branch}`;
}

/** The commits of a push. A deleted branch or a tag pushes none. */
export function readPushedCommits(payload: JsonObject): PushedCommit[] {
  const { commits } = payload;
  if (!Array.isArray(commits)) {
    throw new GithubPayloadError('The push has no "commits" list.');
  }

  return commits.map((commit: unknown) => {
    if (!isObject(commit)) {
      throw new GithubPayloadError("A commit is not an object.");
    }
    const author = isObject(commit.author) ? commit.author : {};
    const committedAt = new Date(requiredText(commit, "timestamp"));
    if (Number.isNaN(committedAt.getTime())) {
      throw new GithubPayloadError("A commit has an unreadable timestamp.");
    }

    return {
      externalId: requiredText(commit, "id"),
      // Git allows an empty message and an author without a name or address.
      message: text(commit.message),
      authorName: text(author.name),
      authorEmail: text(author.email),
      committedAt: committedAt.toISOString(),
      url: requiredText(commit, "url"),
    };
  });
}
