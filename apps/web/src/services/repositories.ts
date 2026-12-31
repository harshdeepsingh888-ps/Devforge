/* Reading what someone enters for a GitHub repository, and what to say about a
   connected one. No React. */

import type { ConnectedRepository } from "../types/api.types.ts";

export interface GithubRepository {
  /** "owner/name", as it was typed. */
  name: string;
  url: string;
}

const OWNER_AND_NAME = /^([a-z\d](?:[a-z\d-]{0,38}))\/([\w.-]{1,100})$/i;

/**
 * Accepts "owner/name" and every address GitHub shows for a repository: the page,
 * a page inside it, and the clone addresses. Null when it is none of those.
 */
export function parseGithubRepository(input: string): GithubRepository | null {
  const path = input
    .trim()
    .replace(/^(?:https?:\/\/(?:www\.)?github\.com\/|(?:www\.)?github\.com\/|(?:ssh:\/\/)?git@github\.com[:/])/i, "");
  const isAddress = path !== input.trim();
  const [owner = "", repository = "", ...rest] = path.split(/[?#]/)[0]!.split("/");
  // "a/b/c" on its own is a mistake; in an address it is a page of the repository.
  if (!isAddress && rest.some((part) => part !== "")) return null;

  const name = repository.replace(/\.git$/i, "");
  if (!OWNER_AND_NAME.test(`${owner}/${name}`) || /^\.+$/.test(name)) return null;

  return { name: `${owner}/${name}`, url: `https://github.com/${owner}/${name}` };
}

/** GitHub's own form for a new webhook, or null for one that has no such page. */
export function newWebhookPage(repository: Pick<ConnectedRepository, "externalId">): string | null {
  const parsed = parseGithubRepository(repository.externalId);
  return parsed && `${parsed.url}/settings/hooks/new`;
}

/** Where GitHub lists the webhooks a repository has, or null as above. */
export function webhooksPage(repository: Pick<ConnectedRepository, "externalId">): string | null {
  const parsed = parseGithubRepository(repository.externalId);
  return parsed && `${parsed.url}/settings/hooks`;
}

/** What asking GitHub brought. */
export function missedMessage(commits: number, pullRequests = 0): string {
  const parts = [
    commits > 0 && (commits === 1 ? "1 commit" : `${commits} commits`),
    pullRequests > 0 && (pullRequests === 1 ? "1 pull request" : `${pullRequests} pull requests`),
  ].filter(Boolean);
  if (parts.length === 0) return "Nothing was missed.";
  return `${parts.join(" and ")} ${commits + pullRequests === 1 ? "was" : "were"} added or updated.`;
}

export const commitCountLabel = (count: number): string =>
  count === 0 ? "No commits yet" : count === 1 ? "1 commit" : `${count} commits`;
