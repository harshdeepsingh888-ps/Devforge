import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";

import { prisma } from "../../../../infrastructure/database/prisma.js";
import { WorkspaceService } from "../../services/workspace.service.js";
import { WorkspaceSlugAlreadyExistsError } from "../../workspace.errors.js";
import { PrismaWorkspaceRepository } from "./prisma-workspace.repository.js";

/**
 * Runs against the real PostgreSQL database named by DATABASE_URL. It proves
 * what the in-memory repository cannot: that a violation of the unique index
 * on Workspace.slug is recognised, also when the requests race.
 */
test("workspaces with the same name can be created at the same time, but an explicit slug stays unique", async (t) => {
  await prisma.$connect();

  const slug = `slug-race-${randomUUID()}`;

  const [ada, grace] = await Promise.all(
    ["ada", "grace"].map((label) =>
      prisma.user.create({
        data: {
          email: `${label}-${slug}@example.com`,
          passwordHash: "hash",
          displayName: label,
        },
      }),
    ),
  );
  assert.ok(ada && grace);

  t.after(async () => {
    await prisma.workspace.deleteMany({ where: { slug: { startsWith: slug } } });
    await prisma.user.deleteMany({ where: { id: { in: [ada.id, grace.id] } } });
    await prisma.$disconnect();
  });

  const service = new WorkspaceService(new PrismaWorkspaceRepository(prisma));

  // The name slugifies to `slug`, so every request wants the same one.
  const created = await Promise.all(
    [ada, ada, grace, grace].map((user) =>
      service.createWorkspace({ name: slug, creatorUserId: user.id }),
    ),
  );

  const slugs = created.map((workspace) => workspace.slug);
  assert.equal(new Set(slugs).size, created.length);
  assert.equal(slugs.filter((value) => value === slug).length, 1);

  await assert.rejects(
    service.createWorkspace({ name: "Other name", slug, creatorUserId: grace.id }),
    WorkspaceSlugAlreadyExistsError,
  );

  const explicit = `${slug}-explicit`;
  const outcomes = await Promise.allSettled(
    [ada, grace].map((user) =>
      service.createWorkspace({ name: "Other name", slug: explicit, creatorUserId: user.id }),
    ),
  );
  const rejected = outcomes.filter((outcome) => outcome.status === "rejected");
  assert.equal(rejected.length, 1);
  assert.ok(rejected[0]?.reason instanceof WorkspaceSlugAlreadyExistsError);
});

test("a workspace is not left behind when its owner cannot be added", async (t) => {
  await prisma.$connect();

  const slug = `no-owner-${randomUUID()}`;

  t.after(async () => {
    await prisma.workspace.deleteMany({ where: { slug } });
    await prisma.$disconnect();
  });

  // An access token outlives its account: a demo account is purged, for one.
  await assert.rejects(
    new WorkspaceService(new PrismaWorkspaceRepository(prisma)).createWorkspace({
      name: slug,
      creatorUserId: `deleted-${randomUUID()}`,
    }),
  );

  assert.equal(await prisma.workspace.count({ where: { slug } }), 0);
});
