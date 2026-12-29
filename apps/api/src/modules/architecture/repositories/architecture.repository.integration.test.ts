import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";

import { prisma } from "../../../infrastructure/database/prisma.js";
import type { ArchitectureDecisionRepository } from "./architecture.repository.js";
import { InMemoryArchitectureDecisionRepository } from "./memory/in-memory-architecture.repository.js";
import { PrismaArchitectureDecisionRepository } from "./prisma/prisma-architecture.repository.js";

/** The same story against both versions, so the fast tests can be trusted. */
const subjects: [string, ArchitectureDecisionRepository][] = [
  ["in memory", new InMemoryArchitectureDecisionRepository()],
  ["PostgreSQL", new PrismaArchitectureDecisionRepository(prisma)],
];

const workspaces = [randomUUID(), randomUUID()];

after(async () => {
  await prisma.workspace.deleteMany({ where: { id: { in: workspaces } } });
  await prisma.$disconnect();
});

for (const [name, decisions] of subjects) {
  test(`decisions ${name}: newest first, and a change only while the status still holds`, async () => {
    const [ours, theirs] = workspaces as [string, string];
    if (name === "PostgreSQL") {
      await prisma.workspace.createMany({
        data: workspaces.map((id) => ({ id, name: "Decisions test", slug: id })),
      });
    }

    const add = async (workspaceId: string, title: string): Promise<string> => {
      const { id } = await decisions.create({
        workspaceId,
        actorUserId: "someone",
        title,
        context: "c",
        decision: "d",
        consequences: "q",
      });
      // The list is ordered by time, in milliseconds.
      await new Promise((resolve) => setTimeout(resolve, 5));
      return id;
    };
    const first = await add(ours, "first");
    const second = await add(ours, "second");
    await add(theirs, "foreign");

    const titles = async (limit?: number) =>
      (await decisions.findByWorkspace(ours, undefined, limit)).map(({ title }) => title);
    assert.deepEqual(await titles(), ["second", "first"]);
    assert.deepEqual(await titles(1), ["second"]);

    // Two people decide at once: exactly one of them does.
    const both = await Promise.all([
      decisions.updateStatus(ours, first, "ACCEPTED", "PROPOSED"),
      decisions.updateStatus(ours, first, "REJECTED", "PROPOSED"),
    ]);
    assert.equal(both.filter(Boolean).length, 1);

    assert.equal(await decisions.update(ours, first, { title: "x" }, "PROPOSED"), null);
    assert.equal(await decisions.update(theirs, second, { title: "x" }), null);
    assert.equal((await decisions.update(ours, second, { title: "new" }, "PROPOSED"))?.title, "new");
    assert.deepEqual(await titles(), ["new", "first"]);
  });
}
