import { createHash, randomUUID } from "node:crypto";

import type { ArchitectureLinkRepository } from "../architecture/repositories/architecture-link.repository.js";
import type { ArchitectureDecisionRepository } from "../architecture/repositories/architecture.repository.js";
import type { DeploymentRepository } from "../cicd/repositories/deployment.repository.js";
import type { PipelineRunRepository } from "../cicd/repositories/pipeline-run.repository.js";
import type { PipelineRepository } from "../cicd/repositories/pipeline.repository.js";
import type { CommitRepository } from "../git/repositories/commit.repository.js";
import type { GitLinkRepository } from "../git/repositories/git-link.repository.js";
import type { PullRequestRepository } from "../git/repositories/pull-request.repository.js";
import type { RepositoryRepository } from "../git/repositories/repository.repository.js";
import { DEMO_COMMITS, DEMO_DECISIONS, DEMO_PEOPLE, DEMO_PULL_REQUESTS } from "./demo.seed.js";

export interface DemoDeliveryRepositories {
  adrs: ArchitectureDecisionRepository;
  architectureLinks: ArchitectureLinkRepository;
  repositories: RepositoryRepository;
  commits: CommitRepository;
  gitLinks: GitLinkRepository;
  pullRequests: PullRequestRepository;
  pipelines: PipelineRepository;
  runs: PipelineRunRepository;
  deployments: DeploymentRepository;
}

const MINUTE_MS = 60 * 1_000;

/**
 * Fills in what is behind the demo's work items: decisions, commits, builds and
 * deployments. It writes through the repositories, not the services, because
 * the services look up every word of a commit message and the visitor waits.
 */
export async function seedDemoDelivery(
  repositories: DemoDeliveryRepositories,
  input: {
    workspaceId: string;
    projectId: string;
    now: Date;
    itemId: (key: string) => string;
    personId: (key: string) => string;
  },
): Promise<void> {
  const { workspaceId, projectId, now, itemId, personId } = input;
  const timestamp = now.toISOString();
  const stamps = { createdAt: timestamp, updatedAt: timestamp };
  const hoursAgo = (hours: number, plusMinutes = 0): string =>
    new Date(
      now.getTime() - hours * 60 * MINUTE_MS + plusMinutes * MINUTE_MS,
    ).toISOString();

  const repository = await repositories.repositories.create({
    id: randomUUID(),
    workspaceId,
    name: "northwind-shop",
    provider: "GITHUB",
    externalId: "northwind-shop",
    url: "",
    projectId,
    movesItemsSince: null,
    movesItemsAsUserId: null,
    lastDeliveryAt: timestamp,
    ...stamps,
  });
  const pipeline = await repositories.pipelines.create({
    id: randomUUID(),
    workspaceId,
    projectId,
    provider: "GITHUB_ACTIONS",
    name: "CI",
    externalId: "ci",
    ...stamps,
  });

  const seedDecision = async (
    entry: (typeof DEMO_DECISIONS)[number],
  ): Promise<void> => {
    const adr = await repositories.adrs.create({
      workspaceId,
      projectId,
      actorUserId: personId(entry.author),
      title: entry.title,
      context: entry.context,
      decision: entry.decision,
      consequences: entry.consequences,
    });

    if (entry.accepted) {
      await repositories.adrs.updateStatus(workspaceId, adr.id, "ACCEPTED");
    }
    for (const item of entry.items) {
      await repositories.architectureLinks.createAdrWorkItemLink({
        workspaceId,
        adrId: adr.id,
        workItemId: itemId(item),
      });
    }
  };

  const seedCommit = async (
    entry: (typeof DEMO_COMMITS)[number],
  ): Promise<void> => {
    const author = DEMO_PEOPLE.find((person) => person.key === entry.author)!;
    const sha = createHash("sha1")
      .update(`${workspaceId}:${entry.message}`)
      .digest("hex");

    const commit = await repositories.commits.create({
      id: randomUUID(),
      workspaceId,
      repositoryId: repository.id,
      externalId: sha,
      message: entry.message,
      authorName: author.displayName,
      authorEmail: `${author.key}@demo.devforge.test`,
      committedAt: hoursAgo(entry.hoursAgo),
      // The repository is made up, so there is no page to link to.
      url: "",
      ...stamps,
    });
    await repositories.gitLinks.linkCommitToWorkItem(
      commit.id,
      itemId(entry.item),
      workspaceId,
    );

    const run = await repositories.runs.create({
      id: randomUUID(),
      workspaceId,
      pipelineId: pipeline.id,
      commitId: commit.id,
      status: entry.build,
      startedAt: hoursAgo(entry.hoursAgo, 1),
      finishedAt: hoursAgo(entry.hoursAgo, 5),
      durationMs: 4 * MINUTE_MS,
      triggeredByUserId: null,
      externalRunId: sha,
      ...stamps,
    });

    for (const deployment of entry.deployments ?? []) {
      await repositories.deployments.create({
        id: randomUUID(),
        workspaceId,
        pipelineRunId: run.id,
        environment: deployment.environment,
        status: "DEPLOYED",
        deployedAt: hoursAgo(deployment.hoursAgo),
        createdAt: timestamp,
      });
    }
  };

  const seedPullRequest = async (
    entry: (typeof DEMO_PULL_REQUESTS)[number],
  ): Promise<void> => {
    const closedAt = entry.mergedHoursAgo === undefined ? null : hoursAgo(entry.mergedHoursAgo);
    await repositories.pullRequests.save(
      {
        id: randomUUID(),
        workspaceId,
        repositoryId: repository.id,
        number: entry.number,
        title: entry.title,
        state: closedAt ? "MERGED" : "OPEN",
        authorName: DEMO_PEOPLE.find((person) => person.key === entry.author)!.displayName,
        // The repository is made up, so there is no page to link to.
        url: "",
        openedAt: hoursAgo(entry.openedHoursAgo),
        closedAt,
        changedAt: closedAt ?? hoursAgo(entry.openedHoursAgo),
      },
      [itemId(entry.item)],
    );
  };

  await Promise.all([
    ...DEMO_PULL_REQUESTS.map(seedPullRequest),
    ...DEMO_DECISIONS.map(seedDecision),
    ...DEMO_COMMITS.map(seedCommit),
  ]);
}
