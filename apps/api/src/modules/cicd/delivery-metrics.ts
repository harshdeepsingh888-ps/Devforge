/** One successful production deployment, with what is needed to measure it. */
export interface ProductionRelease {
  /** The deployment's id. */
  id: string;
  deployedAt: string;
  commitId: string;
  committedAt: string;
  /** When this commit first reached production, inside the period or before. */
  firstDeployedAt: string;
}

export interface DeliveryMetrics {
  from: string;
  to: string;
  /** Successful production deployments in the period. */
  deployments: number;
  deploymentsPerWeek: number;
  /**
   * The median time from a commit to its first production deployment, for
   * commits that first reached production in the period. Null if none did.
   */
  medianLeadTimeMs: number | null;
  /** How many commits the median is based on. */
  leadTimeCommits: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Two of the four DORA metrics. The other two, change failure rate and time to
 * restore, need incident data that does not exist here yet.
 *
 * A pipeline run names one commit, so lead time covers the commit that was
 * deployed and not the others that went out with it.
 */
export function calculateDeliveryMetrics(
  releases: ProductionRelease[],
  from: Date,
  to: Date,
): DeliveryMetrics {
  const leadTimes = new Map<string, number>();

  for (const release of releases) {
    const firstDeployedAt = Date.parse(release.firstDeployedAt);
    const leadTime = firstDeployedAt - Date.parse(release.committedAt);

    // Deploying old code again is a deployment, but not a new delivery. Git
    // dates come from the author's clock, so one can also lie in the future.
    if (firstDeployedAt >= from.getTime() && leadTime >= 0) {
      leadTimes.set(release.commitId, leadTime);
    }
  }

  const weeks = (to.getTime() - from.getTime()) / (7 * DAY_MS);

  return {
    from: from.toISOString(),
    to: to.toISOString(),
    deployments: releases.length,
    deploymentsPerWeek: Math.round((releases.length / weeks) * 100) / 100,
    medianLeadTimeMs: median([...leadTimes.values()]),
    leadTimeCommits: leadTimes.size,
  };
}

function median(values: number[]): number | null {
  const sorted = values.toSorted((a, b) => a - b);
  const upper = sorted[Math.floor(sorted.length / 2)];
  const lower = sorted[Math.floor((sorted.length - 1) / 2)];

  return upper === undefined || lower === undefined
    ? null
    : Math.round((lower + upper) / 2);
}
