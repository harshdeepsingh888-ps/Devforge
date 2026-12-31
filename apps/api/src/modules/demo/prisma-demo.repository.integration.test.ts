import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

import { prisma } from "../../infrastructure/database/prisma.js";
import { createAuthenticationModule } from "../auth/auth.module.js";
import { Argon2PasswordService } from "../auth/services/password.service.js";
import { PrismaArchitectureLinkRepository } from "../architecture/repositories/prisma/prisma-architecture-link.repository.js";
import { PrismaArchitectureDecisionRepository } from "../architecture/repositories/prisma/prisma-architecture.repository.js";
import { PrismaDeploymentRepository } from "../cicd/repositories/prisma/prisma-deployment.repository.js";
import { PrismaPipelineRunRepository } from "../cicd/repositories/prisma/prisma-pipeline-run.repository.js";
import { PrismaPipelineRepository } from "../cicd/repositories/prisma/prisma-pipeline.repository.js";
import { PrismaCommitRepository } from "../git/repositories/prisma/prisma-commit.repository.js";
import { PrismaGitLinkRepository } from "../git/repositories/prisma/prisma-git-link.repository.js";
import { PrismaPullRequestRepository } from "../git/repositories/prisma/prisma-pull-request.repository.js";
import { PrismaRepositoryRepository } from "../git/repositories/prisma/prisma-repository.repository.js";
import { PrismaItemThreadRepository } from "../traceability/prisma-item-thread.repository.js";
import { PrismaReleasedCommitRepository } from "../traceability/prisma-released-commit.repository.js";
import { PrismaProjectRepository } from "../projects/prisma-project.repository.js";
import { PrismaCommentRepository } from "../work-management/repositories/prisma/prisma-comment.repository.js";
import { PrismaWorkItemHistoryRepository } from "../work-management/repositories/prisma/prisma-work-item-history.repository.js";
import { PrismaWorkItemRepository } from "../work-management/repositories/prisma/prisma-work-item.repository.js";
import { PrismaWorkflowRepository } from "../work-management/repositories/prisma/prisma-workflow.repository.js";
import { WorkItemService } from "../work-management/services/work-item.service.js";
import { PrismaTeamRepository } from "../workspaces/repositories/prisma/prisma-team.repository.js";
import { PrismaWorkspaceRepository } from "../workspaces/repositories/prisma/prisma-workspace.repository.js";
import { WorkspaceService } from "../workspaces/services/workspace.service.js";
import { DEMO_ITEMS } from "./demo.seed.js";
import { DemoService } from "./demo.service.js";
import { PrismaDemoRepository } from "./prisma-demo.repository.js";

/**
 * Runs against the real PostgreSQL named by DATABASE_URL. It builds real demos
 * with the real repositories, then lets them expire and sweeps them, to prove
 * what the in-memory tests cannot: that the cascade removes everything a demo
 * made (workspace, project, workflow, work items, comments, history, sessions),
 * and that a real account and a workspace with a real member in it are never
 * swept.
 */
test("the sweep removes expired demos completely and spares real accounts and shared workspaces", async (t) => {
  await prisma.$connect();

  const suffix = randomUUID();

  const authentication = createAuthenticationModule({
    accessToken: {
      secret: "integration-test-signing-secret-that-is-long-enough",
      issuer: "devforge-test",
      audience: "devforge-test",
      expiresInSeconds: 900,
    },
    refreshTokenExpiresInSeconds: 3_600,
  });

  const workspaceRepository = new PrismaWorkspaceRepository();
  const teamRepository = new PrismaTeamRepository(prisma);
  const projectRepository = new PrismaProjectRepository();
  const workflowRepository = new PrismaWorkflowRepository();

  const demoRepository = new PrismaDemoRepository(prisma);

  const demoService = new DemoService({
    users: authentication.userRepository,
    passwords: new Argon2PasswordService(),
    authentication: authentication.authenticationService,
    workspaceService: new WorkspaceService(workspaceRepository),
    workspaceRepository,
    projects: projectRepository,
    workItems: new WorkItemService(
      new PrismaWorkItemRepository(),
      workflowRepository,
      workspaceRepository,
      projectRepository,
      teamRepository,
      new PrismaCommentRepository(),
      new PrismaWorkItemHistoryRepository(),
    ),
    workflows: workflowRepository,
    delivery: {
      adrs: new PrismaArchitectureDecisionRepository(prisma),
      architectureLinks: new PrismaArchitectureLinkRepository(prisma),
      repositories: new PrismaRepositoryRepository(prisma),
      commits: new PrismaCommitRepository(prisma),
      gitLinks: new PrismaGitLinkRepository(prisma),
      pullRequests: new PrismaPullRequestRepository(prisma),
      pipelines: new PrismaPipelineRepository(prisma),
      runs: new PrismaPipelineRunRepository(prisma),
      deployments: new PrismaDeploymentRepository(prisma),
    },
    demoRepository,
  });

  // A real person with a real workspace of their own: the control.
  const realUser = await prisma.user.create({
    data: {
      email: `real-${suffix}@example.com`,
      passwordHash: "hash",
      displayName: "Real Person",
    },
  });
  const realWorkspace = await prisma.workspace.create({
    data: { name: "Real", slug: `real-${suffix}` },
  });
  await prisma.workspaceMember.create({
    data: { workspaceId: realWorkspace.id, userId: realUser.id, role: "OWNER" },
  });

  const lonely = await demoService.start();
  const shared = await demoService.start();

  // A real person who was invited into the second demo's workspace.
  await prisma.workspaceMember.create({
    data: {
      workspaceId: shared.workspaceId,
      userId: realUser.id,
      role: "DEVELOPER",
    },
  });

  t.after(async () => {
    await prisma.workspace.deleteMany({
      where: { id: { in: [realWorkspace.id, shared.workspaceId, lonely.workspaceId] } },
    });
    await prisma.user.deleteMany({
      where: { id: { in: [realUser.id, lonely.user.id, shared.user.id] } },
    });
    await prisma.$disconnect();
  });

  // The demos really were seeded in the database.
  assert.equal(
    await prisma.workItem.count({ where: { workspaceId: lonely.workspaceId } }),
    DEMO_ITEMS.length,
  );
  assert.ok(await prisma.comment.count({ where: { workspaceId: lonely.workspaceId } }) > 0);
  assert.ok(await prisma.workItemHistory.count({ where: { workspaceId: lonely.workspaceId } }) > 0);

  // One finished bug tells the whole story, read back the way the app does.
  const fixed = await prisma.workItem.findFirstOrThrow({
    where: { workspaceId: lonely.workspaceId, title: { startsWith: "Double-clicking" } },
  });
  const thread = await new PrismaItemThreadRepository(prisma).findByWorkItem(
    lonely.workspaceId,
    fixed.id,
  );
  assert.deepEqual(thread.decisions.map((decision) => decision.status), ["ACCEPTED"]);
  assert.deepEqual(thread.pullRequests.map(({ number, state }) => [number, state]), [[17, "MERGED"]]);
  assert.deepEqual(
    thread.commits.map((commit) => commit.builds.map((build) => build.status)),
    [["SUCCESS"], ["FAILED"]],
  );
  assert.deepEqual(
    thread.commits[0]!.builds[0]!.deployments.map((deployment) => deployment.environment),
    ["PROD", "STAGING"],
  );

  // The same item asked for through another workspace has nothing to show.
  assert.deepEqual(
    await new PrismaItemThreadRepository(prisma).findByWorkItem(
      shared.workspaceId,
      fixed.id,
    ),
    { decisions: [], pullRequests: [], pullRequestCount: 0, commits: [], commitCount: 0 },
  );

  // The commit that shipped it, with the work it was for.
  const shippedId = thread.commits[0]!.id;
  const releasedCommits = new PrismaReleasedCommitRepository(prisma);
  const [shipped] = await releasedCommits.findByIds(lonely.workspaceId, [shippedId]);
  assert.equal(shipped!.sha, thread.commits[0]!.sha);
  assert.deepEqual(shipped!.workItems, [
    { id: fixed.id, projectId: fixed.projectId, title: fixed.title },
  ]);
  assert.deepEqual(await releasedCommits.findByIds(shared.workspaceId, [shippedId]), []);

  const lonelyMemberIds = (
    await prisma.workspaceMember.findMany({
      where: { workspaceId: lonely.workspaceId },
      select: { userId: true },
    })
  ).map((member) => member.userId);
  assert.equal(lonelyMemberIds.length, 4);

  // Nothing has expired yet, so a sweep today removes none of these.
  await demoRepository.purgeExpired(new Date(), 1_000);
  assert.ok(await prisma.workspace.findUnique({ where: { id: lonely.workspaceId } }));

  const twoDaysLater = new Date(Date.now() + 48 * 60 * 60 * 1_000);
  const removed = await demoRepository.purgeExpired(twoDaysLater, 1_000);
  assert.ok(removed >= 8, `both demos' accounts were removed (removed ${removed})`);

  // The demo that only demo accounts were in: gone, with everything inside.
  assert.equal(
    await prisma.workspace.findUnique({ where: { id: lonely.workspaceId } }),
    null,
  );
  assert.equal(await prisma.workItem.count({ where: { workspaceId: lonely.workspaceId } }), 0);
  assert.equal(await prisma.comment.count({ where: { workspaceId: lonely.workspaceId } }), 0);
  assert.equal(await prisma.workItemHistory.count({ where: { workspaceId: lonely.workspaceId } }), 0);
  assert.equal(await prisma.project.count({ where: { workspaceId: lonely.workspaceId } }), 0);
  assert.equal(await prisma.commit.count({ where: { workspaceId: lonely.workspaceId } }), 0);
  assert.equal(await prisma.deployment.count({ where: { workspaceId: lonely.workspaceId } }), 0);
  assert.equal(await prisma.architectureDecision.count({ where: { workspaceId: lonely.workspaceId } }), 0);
  assert.equal(await prisma.workflow.count({ where: { workspaceId: lonely.workspaceId } }), 0);
  assert.equal(await prisma.user.count({ where: { id: { in: lonelyMemberIds } } }), 0);
  assert.equal(await prisma.session.count({ where: { userId: lonely.user.id } }), 0);

  // The demo workspace a real person had joined: kept, with only the real
  // member left in it, and the real account untouched.
  assert.ok(await prisma.workspace.findUnique({ where: { id: shared.workspaceId } }));
  const remaining = await prisma.workspaceMember.findMany({
    where: { workspaceId: shared.workspaceId },
  });
  assert.deepEqual(remaining.map((member) => member.userId), [realUser.id]);

  // The real account and its own workspace were never in play.
  assert.ok(await prisma.user.findUnique({ where: { id: realUser.id } }));
  assert.ok(await prisma.workspace.findUnique({ where: { id: realWorkspace.id } }));
  assert.equal(
    await prisma.workspaceMember.count({ where: { workspaceId: realWorkspace.id } }),
    1,
  );
});

test("the sweep ignores any account without a demo expiry, however old", async (t) => {
  await prisma.$connect();

  const user = await prisma.user.create({
    data: {
      email: `old-${randomUUID()}@example.com`,
      passwordHash: "hash",
      displayName: "Old Real Account",
      createdAt: new Date("2020-01-01T00:00:00Z"),
    },
  });

  t.after(async () => {
    await prisma.user.deleteMany({ where: { id: user.id } });
    await prisma.$disconnect();
  });

  await new PrismaDemoRepository(prisma).purgeExpired(
    new Date("2099-01-01T00:00:00Z"),
    1_000,
  );

  assert.ok(await prisma.user.findUnique({ where: { id: user.id } }));
});
