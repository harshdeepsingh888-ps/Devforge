import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";

import { prisma } from "../../../../infrastructure/database/prisma.js";
import { PrismaWorkItemRepository } from "../../../work-management/repositories/prisma/prisma-work-item.repository.js";
import { GitService } from "../../services/git.service.js";
import { PrismaCommitRepository } from "./prisma-commit.repository.js";
import { PrismaGitLinkRepository } from "./prisma-git-link.repository.js";
import { PrismaRepositoryRepository } from "./prisma-repository.repository.js";

// Bigger than a normal push, small enough not to slow the tests that run beside it.
// 2048 commits, the most GitHub sends, was checked by hand.
const PUSH_SIZE = 200;

test("a big push is stored and linked on real PostgreSQL, once", async () => {
  const suffix = randomBytes(6).toString("hex");
  const service = new GitService(
    new PrismaRepositoryRepository(prisma),
    new PrismaCommitRepository(prisma),
    new PrismaGitLinkRepository(prisma),
    new PrismaWorkItemRepository(prisma),
  );
  const user = await prisma.user.create({
    data: { email: `push-${suffix}@example.test`, passwordHash: "x", displayName: "Push" },
  });

  /** A workspace with projects CR and DEV, holding CR-1, CR-2, DEV-1 and DEV-2. */
  async function createWorkspace(name: string) {
    const workspace = await prisma.workspace.create({ data: { name, slug: `${name}-${suffix}` } });
    const workflow = await prisma.workflow.create({
      data: {
        workspaceId: workspace.id,
        name: "Default",
        states: { create: [{ name: "Todo", position: 0, isInitial: true }] },
      },
      include: { states: true },
    });
    for (const key of ["CR", "DEV"]) {
      const project = await prisma.project.create({ data: { workspaceId: workspace.id, name: key, key } });
      await prisma.workItem.createMany({
        data: [1, 2].map((number) => ({
          workspaceId: workspace.id,
          projectId: project.id,
          number,
          type: "TASK" as const,
          title: `${key}-${number}`,
          workflowId: workflow.id,
          workflowStateId: workflow.states[0]!.id,
          reporterUserId: user.id,
        })),
      });
    }
    return workspace;
  }

  const mine = await createWorkspace("push-a");
  const other = await createWorkspace("push-b");

  try {
    const { id } = await service.createRepository({
      workspaceId: mine.id,
      name: "shop",
      externalId: "4242",
      url: "https://github.com/acme/shop",
    });
    const repository = (await service.findRepositoryForWebhook(id))!;
    assert.equal(repository.workspaceId, mine.id);

    const pushed = Array.from({ length: PUSH_SIZE }, (_, index) => ({
      externalId: `sha-${index}`,
      message: index % 2 ? "CR-1 and dev-2" : "nothing to see, CR-77",
      authorName: "Ada",
      authorEmail: "ada@example.test",
      committedAt: "2026-12-23T10:00:00.000Z",
      url: `https://github.com/acme/shop/commit/sha-${index}`,
    }));

    // Twice at the same moment, as a redelivery can overlap with the original.
    const [first, second] = await Promise.all([
      service.recordPush(repository, pushed),
      service.recordPush(repository, pushed),
    ]);
    assert.equal(first.commits, PUSH_SIZE);
    assert.equal(second.commits, PUSH_SIZE);
    assert.equal(first.newLinks + second.newLinks, PUSH_SIZE);
    assert.deepEqual(await service.recordPush(repository, pushed), { commits: PUSH_SIZE, newLinks: 0 });

    assert.equal(await prisma.commit.count({ where: { repositoryId: id } }), PUSH_SIZE);

    // The insert is written by hand, so check that every value lands in its column.
    const odd = {
      externalId: "sha-odd",
      message: "CR-2 quotes ' \" \\ {a,b} NULL, ünï 注文\n\nsecond line",
      authorName: "",
      authorEmail: "o'neil@example.test",
      committedAt: "2026-12-23T04:30:00.000Z",
      url: "https://github.com/acme/shop/commit/sha-odd?a=1,2",
    };
    const before = Date.now();
    await service.recordPush(repository, [odd]);
    const stored = await prisma.commit.findFirstOrThrow({ where: { repositoryId: id, externalId: "sha-odd" } });
    assert.deepEqual(
      {
        externalId: stored.externalId,
        message: stored.message,
        authorName: stored.authorName,
        authorEmail: stored.authorEmail,
        committedAt: stored.committedAt.toISOString(),
        url: stored.url,
      },
      odd,
    );
    assert.equal(stored.workspaceId, mine.id);
    const link = await prisma.commitWorkItemLink.findFirstOrThrow({ where: { commitId: stored.id } });
    assert.equal(link.workspaceId, mine.id);
    for (const written of [stored.createdAt, stored.updatedAt, link.createdAt]) {
      assert.ok(Math.abs(written.getTime() - before) < 60_000, written.toISOString());
    }

    const linked = await prisma.workItem.findMany({
      where: { workspaceId: { in: [mine.id, other.id] }, commitLinks: { some: {} } },
      select: { title: true, workspaceId: true },
      orderBy: { title: "asc" },
    });
    // Not DEV-1, though that project and that number were both named.
    assert.deepEqual(linked, [
      { title: "CR-1", workspaceId: mine.id },
      { title: "CR-2", workspaceId: mine.id },
      { title: "DEV-2", workspaceId: mine.id },
    ]);
  } finally {
    await prisma.workspace.deleteMany({ where: { id: { in: [mine.id, other.id] } } });
    await prisma.user.delete({ where: { id: user.id } });
    await prisma.$disconnect();
  }
});
