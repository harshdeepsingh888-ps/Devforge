import {
  GithubUnavailableError,
  RepositoryNotPublicError,
} from "../git.errors.js";
import type { PushedCommit, ReportedPullRequest } from "../git.types.js";
import { GithubPayloadError, readPullRequest } from "../webhooks/github-payload.js";
import type { CommitSource } from "./commit-source.js";

const PAGE_SIZE = 100;
/** Fewer, because GitHub describes the whole repository twice in each: 26 kB apiece. */
const PULL_REQUESTS = 50;
const MINUTE_MS = 60_000;

/**
 * "owner/name" and nothing else. What people enter becomes part of the address
 * this server calls, so it must not be able to lead anywhere else.
 */
const OWNER_AND_NAME = /^[a-z\d][a-z\d-]{0,38}\/(?!\.{1,2}$)[\w.-]{1,100}$/i;

type JsonObject = Record<string, unknown>;

const object = (value: unknown): JsonObject =>
  typeof value === "object" && value !== null ? (value as JsonObject) : {};
const text = (value: unknown): string =>
  typeof value === "string" ? value : "";

export interface GithubCommitSourceOptions {
  fetch?: typeof fetch;
  timeoutMs?: number;
  now?: () => number;
}

/**
 * Reads public repositories from GitHub's API without an account. GitHub allows
 * 60 such requests an hour per address, which on shared hosting others may use up.
 */
export class GithubCommitSource implements CommitSource {
  private readonly fetch: typeof fetch;
  private readonly timeoutMs: number;
  private readonly now: () => number;
  /** GitHub said to wait until then. Asking earlier only makes it longer. */
  private waitUntil = 0;

  constructor(options: GithubCommitSourceOptions = {}) {
    this.fetch = options.fetch ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 8_000;
    this.now = options.now ?? Date.now;
  }

  async listCommits(
    externalId: string,
    since: Date,
    page: number,
  ): Promise<{ commits: PushedCommit[]; isLastPage: boolean }> {
    const list = await this.ask(externalId, "commits", {
      since: since.toISOString(),
      per_page: String(PAGE_SIZE),
      page: String(page),
    });
    return { commits: list.map(readCommit), isLastPage: list.length < PAGE_SIZE };
  }

  async listPullRequests(externalId: string): Promise<ReportedPullRequest[]> {
    const list = await this.ask(externalId, "pulls", {
      state: "all",
      sort: "updated",
      direction: "desc",
      per_page: String(PULL_REQUESTS),
    });
    return list.flatMap((entry) => {
      try {
        return [readPullRequest(entry)];
      } catch (error) {
        // One that cannot be read must not keep all the others, and the commits, away.
        if (error instanceof GithubPayloadError) return [];
        throw error;
      }
    });
  }

  /** One of the lists GitHub has of a repository. Empty when it has nothing yet. */
  private async ask(
    externalId: string,
    what: "commits" | "pulls",
    parameters: Record<string, string>,
  ): Promise<unknown[]> {
    if (!OWNER_AND_NAME.test(externalId)) throw new RepositoryNotPublicError();
    if (this.now() < this.waitUntil) throw this.busy();

    const query = new URLSearchParams(parameters);

    let status: number;
    let body: unknown;
    try {
      const response = await this.fetch(
        `https://api.github.com/repos/${externalId}/${what}?${query}`,
        {
          headers: {
            accept: "application/vnd.github+json",
            "user-agent": "devforge",
          },
          // A renamed repository redirects. Its webhook stops matching too.
          redirect: "manual",
          signal: AbortSignal.timeout(this.timeoutMs),
        },
      );
      status = response.status;
      if (status === 429 || (status === 403 && this.isLimit(response.headers))) {
        this.waitUntil = this.readWaitUntil(response.headers);
        throw this.busy();
      }
      body = status === 200 ? await response.json() : null;
    } catch (error) {
      if (error instanceof GithubUnavailableError) throw error;
      throw new GithubUnavailableError(undefined, { cause: error });
    }

    // GitHub answers 409 for a repository without any commits.
    if (status === 409) return [];
    if (status === 404 || (status >= 300 && status < 400)) {
      throw new RepositoryNotPublicError();
    }
    if (!Array.isArray(body)) {
      throw new GithubUnavailableError(undefined, {
        cause: `GitHub answered ${status}`,
      });
    }

    return body;
  }

  private isLimit(headers: Headers): boolean {
    return (
      headers.get("x-ratelimit-remaining") === "0" || headers.has("retry-after")
    );
  }

  /** Between a minute and an hour from now, whatever the headers say. */
  private readWaitUntil(headers: Headers): number {
    const now = this.now();
    const seconds = Number(headers.get("retry-after"));
    const until =
      seconds > 0
        ? now + seconds * 1000
        : Number(headers.get("x-ratelimit-reset")) * 1000;
    return Math.min(
      Math.max(until || 0, now + MINUTE_MS),
      now + 60 * MINUTE_MS,
    );
  }

  private busy(): GithubUnavailableError {
    const minutes = Math.ceil((this.waitUntil - this.now()) / MINUTE_MS);
    return new GithubUnavailableError(
      `GitHub is not taking more requests from this server right now. Try again in ${
        minutes === 1 ? "a minute" : `${minutes} minutes`
      }.`,
    );
  }
}

function readCommit(value: unknown): PushedCommit {
  const { sha, html_url: url, commit } = object(value);
  const { message, author, committer } = object(commit);
  const committedAt = new Date(text(object(committer).date));
  if (!text(sha) || !text(url) || Number.isNaN(committedAt.getTime())) {
    throw new GithubUnavailableError(undefined, {
      cause: "GitHub sent a commit without an id, address or date",
    });
  }

  return {
    externalId: text(sha),
    // Git allows an empty message and an author without a name or address.
    message: text(message),
    authorName: text(object(author).name),
    authorEmail: text(object(author).email),
    committedAt: committedAt.toISOString(),
    url: text(url),
  };
}
