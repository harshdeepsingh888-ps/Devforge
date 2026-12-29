import assert from "node:assert/strict";
import test from "node:test";

import { prisma } from "../../../../infrastructure/database/prisma.js";
import { PrismaWorkItemRepository } from "./prisma-work-item.repository.js";
import { PrismaWorkflowRepository } from "./prisma-workflow.repository.js";
import { PrismaCommentRepository } from "./prisma-comment.repository.js";
import { PrismaWorkItemHistoryRepository } from "./prisma-work-item-history.repository.js";
import { PrismaProjectRepository } from "../../../projects/prisma-project.repository.js";
import { WorkItemService } from "../../services/work-item.service.js";

test("Real PostgreSQL Database V2 Integration & Persistence Verification", async () => {
  // Verify database connection
  await prisma.$connect();

  const workItemRepo = new PrismaWorkItemRepository(prisma);
  const workflowRepo = new PrismaWorkflowRepository(prisma);
  const commentRepo = new PrismaCommentRepository(prisma);
  const historyRepo = new PrismaWorkItemHistoryRepository(prisma);

  // Setup minimal DB entities in PostgreSQL
  const user = await prisma.user.create({
    data: {
      email: `db-test-${Date.now()}@devforge.io`,
      passwordHash: "hash-123",
      displayName: "Real DB Tester",
    },
  });

  const workspace = await prisma.workspace.create({
    data: {
      name: "Real DB Workspace",
      slug: `real-db-ws-${Date.now()}`,
    },
  });

  await prisma.workspaceMember.create({
    data: {
      workspaceId: workspace.id,
      userId: user.id,
      role: "OWNER",
    },
  });

  const projectRepo = new PrismaProjectRepository(prisma);
  const project = await projectRepo.create({
    workspaceId: workspace.id,
    name: "Real DB Project",
  });
  assert.equal(project.key, "RDP");

  // Mock workspace repo for WorkItemService
  const workspaceRepoMock: any = {
    findMembership: async (wsId: string, uId: string) => {
      const member = await prisma.workspaceMember.findUnique({
        where: { workspaceId_userId: { workspaceId: wsId, userId: uId } },
      });
      return member ? { workspaceId: member.workspaceId, role: member.role } : null;
    },
  };

  const workItemService = new WorkItemService(
    workItemRepo,
    workflowRepo,
    workspaceRepoMock,
    projectRepo,
    undefined,
    commentRepo,
    historyRepo,
  );

  // 1. Create Workflow in PostgreSQL
  const workflow = await workflowRepo.createWorkflow({
    workspaceId: workspace.id,
    name: "Real DB Workflow",
    isDefault: true,
  });

  assert.ok(workflow.id);
  assert.equal(workflow.name, "Real DB Workflow");

  // 2. Create EPIC WorkItem in PostgreSQL
  const epic = await workItemService.createWorkItem({
    workspaceId: workspace.id,
    projectId: project.id,
    actorUserId: user.id,
    type: "EPIC",
    title: "PostgreSQL Real Epic",
    priority: "URGENT",
  });

  assert.ok(epic.id);
  assert.equal(epic.type, "EPIC");
  assert.equal(epic.key, "RDP-1");

  // 3. Create FEATURE under EPIC in PostgreSQL
  const feature = await workItemService.createWorkItem({
    workspaceId: workspace.id,
    projectId: project.id,
    actorUserId: user.id,
    type: "FEATURE",
    title: "PostgreSQL Real Feature",
    parentId: epic.id,
  });

  assert.equal(feature.parentId, epic.id);

  // 4. Transition State in PostgreSQL
  const states = await workflowRepo.findStatesByWorkflow(workflow.id);
  const inProgressState = states.find((s) => s.category === "STARTED")!;

  const transitioned = await workItemService.transitionState({
    workspaceId: workspace.id,
    workItemId: feature.id,
    actorUserId: user.id,
    targetStateId: inProgressState.id,
  });

  assert.equal(transitioned.workflowStateId, inProgressState.id);

  // 5. Add Comment in PostgreSQL
  const comment = await workItemService.addComment({
    workspaceId: workspace.id,
    workItemId: feature.id,
    actorUserId: user.id,
    content: "Persistence verified on PostgreSQL database.",
  });

  assert.equal(comment.content, "Persistence verified on PostgreSQL database.");

  // 6. Query Audit History from PostgreSQL
  const history = await historyRepo.findByWorkItem(workspace.id, feature.id);
  assert.ok(history.length >= 2);

  // 7. Items created at the same moment each get their own number, and the
  // number of a deleted item is not given out again.
  const createTask = (title: string) =>
    workItemService.createWorkItem({
      workspaceId: workspace.id,
      projectId: project.id,
      actorUserId: user.id,
      type: "TASK",
      title,
    });
  const together = await Promise.all(
    Array.from({ length: 8 }, (_, index) => createTask(`Together ${index}`)),
  );
  assert.deepEqual(
    together.map((item) => item.number).sort((a, b) => a - b),
    [3, 4, 5, 6, 7, 8, 9, 10],
  );

  const newest = together.find((item) => item.number === 10)!;
  assert.equal(await workItemRepo.delete(workspace.id, newest.id), true);
  assert.equal((await createTask("After a delete")).key, "RDP-11");

  // Every read carries the key, not only the insert.
  assert.equal((await workItemRepo.findById(workspace.id, epic.id))?.key, "RDP-1");
  assert.equal((await workItemRepo.findChildren(workspace.id, epic.id))[0]?.key, "RDP-2");
  assert.equal(transitioned.key, "RDP-2");

  // 8. Projects created at the same moment with the same name get different keys.
  const twins = await Promise.all(
    Array.from({ length: 3 }, () =>
      projectRepo.create({ workspaceId: workspace.id, name: "Twin Peaks" }),
    ),
  );
  assert.deepEqual(twins.map((twin) => twin.key).sort(), ["TP", "TP2", "TP3"]);

  // Another workspace cannot use up this project's numbers.
  assert.equal(await projectRepo.allocateItemNumber("another-workspace", project.id), null);

  // Cleanup test data
  await prisma.workspace.delete({ where: { id: workspace.id } });
  await prisma.user.delete({ where: { id: user.id } });
  await prisma.$disconnect();
});
