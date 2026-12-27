import type { ProductionRelease } from "../cicd/delivery-metrics.js";

/** The code in a release and the work it was for. No email address. */
export interface ReleasedCommit {
  id: string;
  sha: string;
  message: string;
  authorName: string;
  url: string;
  workItems: { id: string; projectId: string; title: string }[];
}

/** One time a commit reached production. */
export interface Release {
  id: string;
  deployedAt: string;
  /** False when this commit had been in production before. */
  isFirst: boolean;
  /** From commit to production. Null for a repeat, or if the dates disagree. */
  leadTimeMs: number | null;
  commit: ReleasedCommit;
}

/** Enough to read; a busy workspace does not get a page of thousands. */
export const RELEASE_LIMIT = 50;

export interface ReleasedCommitRepository {
  /** In any order. A commit of another workspace is left out. */
  findByIds(workspaceId: string, commitIds: string[]): Promise<ReleasedCommit[]>;
}

/** The newest releases first, at most RELEASE_LIMIT. Takes them oldest first. */
export async function describeReleases(
  workspaceId: string,
  releases: ProductionRelease[],
  commits: ReleasedCommitRepository,
): Promise<Release[]> {
  const newest = releases.slice(-RELEASE_LIMIT).reverse();
  if (newest.length === 0) return [];

  const found = await commits.findByIds(workspaceId, [
    ...new Set(newest.map((release) => release.commitId)),
  ]);
  const byId = new Map(found.map((commit) => [commit.id, commit]));

  return newest.flatMap((release) => {
    const commit = byId.get(release.commitId);
    if (!commit) return [];

    const isFirst = release.deployedAt === release.firstDeployedAt;
    const leadTimeMs =
      Date.parse(release.deployedAt) - Date.parse(release.committedAt);

    return [
      {
        id: release.id,
        deployedAt: release.deployedAt,
        isFirst,
        leadTimeMs: isFirst && leadTimeMs >= 0 ? leadTimeMs : null,
        commit,
      },
    ];
  });
}
