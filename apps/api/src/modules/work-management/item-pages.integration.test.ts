import assert from "node:assert/strict";
import test from "node:test";

import { prisma } from "../../infrastructure/database/prisma.js";
import { setupItem } from "./item.test-support.js";

test("reading page by page gives every item once, also when they were made in one moment", async (t) => {
  const { item, workspaceId, projectId, send } = await setupItem(t);
  const { workflowId, workflowStateId, reporterUserId, createdAt } =
    await prisma.workItem.findUniqueOrThrow({ where: { id: item.id } });
  await prisma.workItem.createMany({
    data: [4, 2, 6, 3, 7, 5].map((number) => ({
      workspaceId,
      projectId,
      workflowId,
      workflowStateId,
      reporterUserId,
      createdAt,
      number,
      type: "TASK",
      title: `Item ${number}`,
    })),
  });

  const numbersOf = async (order: string): Promise<number[]> => {
    const pages = await Promise.all(
      [1, 2, 3, 4].map((page) =>
        send(
          "GET",
          `/${workspaceId}/projects/${projectId}/work-items?limit=2&page=${page}&order=${order}`,
        ),
      ),
    );
    return pages.flatMap(({ body }) => body.data.map(({ number }: { number: number }) => number));
  };
  assert.deepEqual(await numbersOf("desc"), [7, 6, 5, 4, 3, 2, 1]);
  assert.deepEqual(await numbersOf("asc"), [1, 2, 3, 4, 5, 6, 7]);
});
