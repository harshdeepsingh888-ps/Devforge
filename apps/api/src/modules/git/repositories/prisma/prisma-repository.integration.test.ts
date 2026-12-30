import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";

import { prisma } from "../../../../infrastructure/database/prisma.js";
import { DuplicateRepositoryError, RepositoryInUseError } from "../../git.errors.js";
import { GitService } from "../../services/git.service.js";
import { PrismaCommitRepository } from "./prisma-commit.repository.js";
import { PrismaGitLinkRepository } from "./prisma-git-link.repository.js";
import { PrismaRepositoryRepository } from "./prisma-repository.repository.js";

test("repositories on real PostgreSQL: listed with counts, unique, removable while empty", async () => {
  const suffix = randomBytes(6).toString("hex");
  const store = new PrismaRepositoryRepository(prisma);
  const service = new GitService(
    store,
    new PrismaCommitRepository(prisma),
    new PrismaGitLinkRepository(prisma),
  );
  const [mine, other] = await Promise.all(
    ["repos-a", "repos-b"].map((name) =>
      prisma.workspace.create({ data: { name, slug: `${name}-${suffix}` } }),
    ),
  );
  const connect = (workspaceId: string, externalId: string) =>
    service.createRepository({
      workspaceId,
      name: externalId,
      externalId,
      url: `https://github.com/${externalId}`,
    });

  try {
    const shop = await connect(mine!.id, "Acme/Shop");
    const empty = await connect(mine!.id, "acme/empty");
    await connect(other!.id, "acme/shop");
    await assert.rejects(connect(mine!.id, "acme/SHOP"), DuplicateRepositoryError);

    const twoAtOnce = await Promise.allSettled([
      connect(mine!.id, "acme/race"),
      connect(mine!.id, "acme/race"),
    ]);
    assert.deepEqual(twoAtOnce.map(({ status }) => status).sort(), ["fulfilled", "rejected"]);

    await service.recordPush(shop, [
      {
        externalId: "a".repeat(40),
        message: "first",
        authorName: "",
        authorEmail: "",
        committedAt: new Date().toISOString(),
        url: "https://github.com/acme/shop/commit/a",
      },
    ]);
    await service.recordDelivery(shop.id);

    const listed = await service.listRepositories(mine!.id);
    assert.deepEqual(
      listed.map((entry) => [entry.externalId, entry.commitCount]).sort(),
      [["acme/empty", 0], ["acme/race", 0], ["acme/shop", 1]],
    );
    const delivered = listed.filter((entry) => entry.lastDeliveryAt !== null);
    assert.deepEqual(delivered.map(({ id }) => id), [shop.id]);

    // Other tests share this database, so look only for the ones from here.
    const mineOrOther = new Set([mine!.id, other!.id]);
    const reached = await store.findReachedInAnyWorkspace(1000);
    assert.deepEqual(
      reached.filter(({ workspaceId }) => mineOrOther.has(workspaceId)).map(({ id }) => id),
      [shop.id],
    );
    assert.equal((await store.findReachedInAnyWorkspace(1)).length, 1);

    // The database refuses by itself, not only the check before it.
    assert.equal(await store.deleteWithoutCommits(mine!.id, shop.id), false);
    await assert.rejects(service.removeRepository(mine!.id, shop.id), RepositoryInUseError);
    assert.equal(await store.deleteWithoutCommits(other!.id, empty.id), false);
    await service.removeRepository(mine!.id, empty.id);
    assert.equal((await service.listRepositories(mine!.id)).length, 2);

    // A delivery for a repository that is gone is not an error.
    await service.recordDelivery(empty.id);
  } finally {
    await prisma.workspace.deleteMany({ where: { id: { in: [mine!.id, other!.id] } } });
    await prisma.$disconnect();
  }
});
