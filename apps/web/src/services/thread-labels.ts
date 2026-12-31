/* Words and tones for what is behind a work item. No React, so it is testable. */

export interface ThreadLabel {
  text: string;
  tone: "good" | "bad" | "quiet";
}

const DECISIONS: Record<string, ThreadLabel> = {
  PROPOSED: { text: "Proposed", tone: "quiet" },
  ACCEPTED: { text: "Accepted", tone: "good" },
  REJECTED: { text: "Rejected", tone: "bad" },
  DEPRECATED: { text: "No longer used", tone: "quiet" },
};

const BUILDS: Record<string, ThreadLabel> = {
  PENDING: { text: "waiting", tone: "quiet" },
  RUNNING: { text: "running", tone: "quiet" },
  SUCCESS: { text: "passed", tone: "good" },
  FAILED: { text: "failed", tone: "bad" },
  CANCELED: { text: "canceled", tone: "quiet" },
};

const ENVIRONMENTS: Record<string, string> = {
  DEV: "development",
  STAGING: "staging",
  PROD: "production",
};

const PULL_REQUESTS: Record<string, ThreadLabel> = {
  OPEN: { text: "Open", tone: "quiet" },
  DRAFT: { text: "Draft", tone: "quiet" },
  MERGED: { text: "Merged", tone: "good" },
  CLOSED: { text: "Closed without merging", tone: "quiet" },
};

/** A status this version does not know is shown as words, never as a constant. */
const plain = (value: string): string =>
  value.toLowerCase().replace(/_/g, " ");

export const decisionLabel = (status: string): ThreadLabel =>
  DECISIONS[status] ?? { text: plain(status), tone: "quiet" };

export const pullRequestLabel = (state: string): ThreadLabel =>
  PULL_REQUESTS[state] ?? { text: plain(state), tone: "quiet" };

export function buildLabel(build: {
  pipelineName: string;
  status: string;
}): ThreadLabel {
  const { text, tone } = BUILDS[build.status] ?? {
    text: plain(build.status),
    tone: "quiet" as const,
  };
  return { text: `${build.pipelineName || "Build"} ${text}`, tone };
}

export function deploymentLabel(deployment: {
  environment: string;
  status: string;
}): ThreadLabel {
  const where =
    ENVIRONMENTS[deployment.environment] ?? plain(deployment.environment);

  switch (deployment.status) {
    case "DEPLOYED":
      return { text: `Deployed to ${where}`, tone: "good" };
    case "FAILED":
      return { text: `Deploy to ${where} failed`, tone: "bad" };
    case "ROLLED_BACK":
      return { text: `Rolled back on ${where}`, tone: "bad" };
    default:
      return { text: `${where}: ${plain(deployment.status)}`, tone: "quiet" };
  }
}

/** The first line of a commit message, which is its title. */
export const commitTitle = (message: string): string =>
  message.split("\n", 1)[0]!.trim() || "(no message)";

/**
 * The address to link a commit to, or null. Commit records come from outside,
 * so anything that is not a plain web address (javascript: above all) is
 * shown as text instead.
 */
export function commitHref(url: string): string | null {
  try {
    const { protocol, href } = new URL(url);
    return protocol === "https:" || protocol === "http:" ? href : null;
  } catch {
    return null;
  }
}
