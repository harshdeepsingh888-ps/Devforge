import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";

import { prisma } from "../../../infrastructure/database/prisma.js";
import type { CommitRepository } from "../../git/repositories/commit.repository.js";
import { InMemoryCommitRepository } from "../../git/repositories/memory/in-memory-commit.repository.js";
import { PrismaCommitRepository } from "../../git/repositories/prisma/prisma-commit.repository.js";
import type {
  DeploymentEnvironment,
  DeploymentStatus,
} from "../cicd.types.js";
import type { DeploymentRepository } from "./deployment.repository.js";
import { InMemoryDeploymentRepository } from "./memory/in-memory-deployment.repository.js";
import { InMemoryPipelineRunRepository } from "./memory/in-memory-pipeline-run.repository.js";
import type { PipelineRunRepository } from "./pipeline-run.repository.js";
import { PrismaDeploymentRepository } from "./prisma/prisma-deployment.repository.js";
import { PrismaPipelineRunRepository } from "./prisma/prisma-pipeline-run.repository.js";

/**
 * The same scenario against both versions of the repository, because the fast
 * tests are only worth something if the in-memory one behaves like the
 * database one.
 */
interface Subject {
  name: string;
  runs: PipelineRunRepository;
  commits: CommitRepository;
  deployments: DeploymentRepository;
  /** Creates the workspace, repository and pipeline that records point to. */
  createParents(ids: Parents): Promise<void>;
}

interface Parents {
  workspaceId: string;
  repositoryId: string;
  pipelineId: string;
}

const memoryRuns = new InMemoryPipelineRunRepository();
const memoryCommits = new InMemoryCommitRepository();
const createdWorkspaces: string[] = [];

const subjects: Subject[] = [
  {
    name: "in memory",
    runs: memoryRuns,
    commits: memoryCommits,
    deployments: new InMemoryDeploymentRepository(memoryRuns, memoryCommits),
    createParents: async () => {},
  },
  {
    name: "PostgreSQL",
    runs: new PrismaPipelineRunRepository(prisma),
    commits: new PrismaCommitRepository(prisma),
    deployments: new PrismaDeploymentRepository(prisma),
    createParents: async ({ workspaceId, repositoryId, pipelineId }) => {
      await prisma.workspace.create({
        data: { id: workspaceId, name: "Deployments test", slug: workspaceId },
      });
      createdWorkspaces.push(workspaceId);

      const project = await prisma.project.create({
        data: { workspaceId, name: "Deployments test", key: "REL" },
      });
      await prisma.repository.create({
        data: {
          id: repositoryId,
          workspaceId,
          name: "repo",
          externalId: "repo",
          url: "https://example.com/repo",
        },
      });
      await prisma.pipeline.create({
        data: {
          id: pipelineId,
          workspaceId,
          projectId: project.id,
          name: "CI",
          externalId: "ci",
        },
      });
    },
  },
];

after(async () => {
  await prisma.workspace.deleteMany({
    where: { id: { in: createdWorkspaces } },
  });
  await prisma.$disconnect();
});

for (const { name, runs, commits, deployments, createParents } of subjects) {
  test(`deployments ${name}: production releases and lookups by commit`, async () => {
    const now = "2026-12-01T00:00:00.000Z";

    async function workspace() {
      const ids = {
        workspaceId: randomUUID(),
        repositoryId: randomUUID(),
        pipelineId: randomUUID(),
      };
      await createParents(ids);

      return {
        workspaceId: ids.workspaceId,

        async commit(committedAt: string): Promise<string> {
          const id = randomUUID();
          await commits.create({
            id,
            workspaceId: ids.workspaceId,
            repositoryId: ids.repositoryId,
            externalId: id,
            message: "change",
            authorName: "Ada",
            authorEmail: "ada@example.com",
            committedAt,
            url: "https://example.com/commit",
            createdAt: now,
            updatedAt: now,
          });
          return id;
        },

        /** A run of its own for every deployment, like a real pipeline. */
        async deploy(
          commitId: string,
          deployedAt: string,
          environment: DeploymentEnvironment = "PROD",
          status: DeploymentStatus = "DEPLOYED",
        ): Promise<string> {
          const id = randomUUID();
          const runId = randomUUID();
          await runs.create({
            id: runId,
            workspaceId: ids.workspaceId,
            pipelineId: ids.pipelineId,
            commitId,
            status: "SUCCESS",
            startedAt: now,
            finishedAt: now,
            durationMs: 0,
            triggeredByUserId: null,
            externalRunId: runId,
            createdAt: now,
            updatedAt: now,
          });
          await deployments.create({
            id,
            workspaceId: ids.workspaceId,
            pipelineRunId: runId,
            environment,
            status,
            deployedAt,
            createdAt: now,
          });
          return id;
        },
      };
    }

    const ours = await workspace();
    const theirs = await workspace();

    const old = await ours.commit("2026-11-01T00:00:00.000Z");
    const fresh = await ours.commit("2026-12-03T00:00:00.000Z");
    const foreign = await theirs.commit("2026-12-03T00:00:00.000Z");

    await ours.deploy(old, "2026-11-02T00:00:00.000Z");
    await ours.deploy(fresh, "2026-12-03T01:00:00.000Z", "STAGING");
    await ours.deploy(fresh, "2026-12-03T02:00:00.000Z", "PROD", "FAILED");
    const first = await ours.deploy(fresh, "2026-12-03T03:00:00.000Z");
    await ours.deploy(fresh, "2026-12-04T00:00:00.000Z", "PROD", "ROLLED_BACK");
    const again = await ours.deploy(old, "2026-12-05T00:00:00.000Z");
    await ours.deploy(fresh, "2026-12-20T00:00:00.000Z");
    await theirs.deploy(foreign, "2026-12-03T04:00:00.000Z");

    assert.deepEqual(
      await deployments.findProductionReleases(
        ours.workspaceId,
        new Date("2026-12-01T00:00:00.000Z"),
        new Date("2026-12-15T00:00:00.000Z"),
      ),
      [
        {
          id: first,
          deployedAt: "2026-12-03T03:00:00.000Z",
          commitId: fresh,
          committedAt: "2026-12-03T00:00:00.000Z",
          firstDeployedAt: "2026-12-03T03:00:00.000Z",
        },
        {
          id: again,
          deployedAt: "2026-12-05T00:00:00.000Z",
          commitId: old,
          committedAt: "2026-11-01T00:00:00.000Z",
          firstDeployedAt: "2026-11-02T00:00:00.000Z",
        },
      ],
    );

    const ofOld = await deployments.findByCommit(ours.workspaceId, old);
    assert.deepEqual(
      ofOld.map((deployment) => deployment.deployedAt),
      ["2026-12-05T00:00:00.000Z", "2026-11-02T00:00:00.000Z"],
    );
    assert.deepEqual(
      await deployments.findByCommit(ours.workspaceId, foreign),
      [],
    );
  });
}
