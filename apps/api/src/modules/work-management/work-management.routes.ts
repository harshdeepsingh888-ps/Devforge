import type { FastifyPluginAsync } from "fastify";
import type { WorkspaceService } from "../workspaces/services/workspace.service.js";
import type { WorkItemService } from "./services/work-item.service.js";
import type { WorkflowRepository } from "./repositories/workflow.repository.js";
import type { WorkItemRepository } from "./repositories/work-item.repository.js";
import type { CommentRepository } from "./repositories/comment.repository.js";
import type { WorkItemHistoryRepository } from "./repositories/work-item-history.repository.js";
import type { UserRepository } from "../auth/repositories/user.repository.js";
import { withPeople, withAuthors } from "./work-management.people.js";
import {
  createWorkspaceTenantGuard,
  requireWorkspaceRole,
} from "../workspaces/plugins/workspace-tenant.plugin.js";
import { handleWorkManagementError } from "./work-management.error-mapper.js";
import {
  createWorkItemSchema,
  listWorkItemsSchema,
  getItemRefsSchema,
  getMyWorkSchema,
  getWorkItemSchema,
  updateWorkItemSchema,
  transitionWorkItemSchema,
  dropWorkItemSchema,
  moveToProjectSchema,
  changeWorkItemsSchema,
  getChildrenSchema,
  addBlockerSchema,
  removeBlockerSchema,
  getWorkItemHistorySchema,
  createWorkflowSchema,
  listWorkflowsSchema,
  addReviewStateSchema,
  getWorkflowSchema,
  createCommentSchema,
  listCommentsSchema,
  updateCommentSchema,
  settleQuestionSchema,
  deleteCommentSchema,
  deleteWorkItemSchema,
} from "./work-management.schemas.js";
import type {
  WorkItemPriority,
  WorkItemType,
} from "./work-management.types.js";
import type { ProjectRepository } from "../projects/project.repository.js";
import { ItemsChanger, type ItemsChange } from "./services/items-changer.js";
import { describeMyWork } from "./services/my-work.service.js";
import { CommentNotFoundError, WorkflowNotFoundError, WorkItemNotFoundError } from "./work-management.errors.js";

export interface WorkManagementRoutesOptions {
  workspaceService: WorkspaceService;
  workItemService: WorkItemService;
  projectRepository: Pick<ProjectRepository, "findAllByWorkspaceId" | "findById">;
  workflowRepository: WorkflowRepository;
  workItemRepository: WorkItemRepository;
  commentRepository: CommentRepository;
  workItemHistoryRepository: WorkItemHistoryRepository;
  /** Resolves comment authors and history actors to display names. */
  userRepository: UserRepository;
}

export const workManagementRoutes: FastifyPluginAsync<
  WorkManagementRoutesOptions
> = async (app, options) => {
  const {
    workspaceService,
    workItemService,
    projectRepository,
    workflowRepository,
    workItemRepository,
    commentRepository,
    workItemHistoryRepository,
    userRepository,
  } = options;

  const requireWorkspaceMember = createWorkspaceTenantGuard(workspaceService);
  const itemsChanger = new ItemsChanger(workItemService, workItemRepository, workflowRepository);

  app.addHook("preHandler", requireWorkspaceMember);

  // --------------------------------------------------------------------------
  // WORK ITEM ENDPOINTS
  // --------------------------------------------------------------------------

  // CREATE WORK ITEM
  app.post<{
    Params: { workspaceId: string; projectId: string };
    Body: {
      type: WorkItemType;
      title: string;
      description?: string | null;
      parentId?: string | null;
      workflowId?: string | null;
      assigneeUserId?: string | null;
      teamId?: string | null;
      priority?: WorkItemPriority;
      isIdea?: boolean;
      storyPoints?: number | null;
      dueDate?: string | null;
    };
  }>(
    "/projects/:projectId/work-items",
    {
      preHandler: [requireWorkspaceRole("DEVELOPER")],
      schema: createWorkItemSchema,
    },
    async (request, reply) => {
      const actorUserId = request.auth!.userId;
      try {
        const item = await workItemService.createWorkItem({
          workspaceId: request.params.workspaceId,
          projectId: request.params.projectId,
          actorUserId,
          type: request.body.type,
          title: request.body.title,
          description: request.body.description,
          parentId: request.body.parentId,
          workflowId: request.body.workflowId ?? undefined,
          assigneeUserId: request.body.assigneeUserId,
          teamId: request.body.teamId,
          priority: request.body.priority,
          storyPoints: request.body.storyPoints,
          dueDate: request.body.dueDate,
          isIdea: request.body.isIdea,
        });

        return reply.code(201).send({ data: item });
      } catch (error) {
        return handleWorkManagementError(error, reply);
      }
    },
  );

  // LIST WORK ITEMS (FILTERING & PAGINATION)
  app.get<{
    Params: { workspaceId: string; projectId: string };
    Querystring: {
      type?: WorkItemType;
      workflowStateId?: string;
      assigneeUserId?: string;
      teamId?: string;
      priority?: WorkItemPriority;
      parentId?: string;
      page?: number;
      limit?: number;
      orderBy?: "createdAt" | "updatedAt";
      order?: "asc" | "desc";
    };
  }>(
    "/projects/:projectId/work-items",
    {
      preHandler: [requireWorkspaceRole("VIEWER")],
      schema: listWorkItemsSchema,
    },
    async (request, reply) => {
      try {
        const { workspaceId, projectId } = request.params;
        const allItems = await workItemRepository.findByWorkspace(
          workspaceId,
          projectId,
        );

        const {
          type,
          workflowStateId,
          assigneeUserId,
          teamId,
          priority,
          parentId,
          page = 1,
          limit = 20,
          orderBy = "createdAt",
          order = "desc",
        } = request.query;

        let filtered = allItems;
        if (type) filtered = filtered.filter((i) => i.type === type);
        if (workflowStateId)
          filtered = filtered.filter((i) => i.workflowStateId === workflowStateId);
        if (assigneeUserId)
          filtered = filtered.filter((i) => i.assigneeUserId === assigneeUserId);
        if (teamId) filtered = filtered.filter((i) => i.teamId === teamId);
        if (priority) filtered = filtered.filter((i) => i.priority === priority);
        if (parentId) filtered = filtered.filter((i) => i.parentId === parentId);

        filtered.sort((a, b) => {
          const valA = Date.parse(a[orderBy]);
          const valB = Date.parse(b[orderBy]);
          // Items made in the same moment need an order too, the same on every page.
          const difference = valA - valB || a.number - b.number;
          return order === "asc" ? difference : -difference;
        });

        const total = filtered.length;
        const startIndex = (page - 1) * limit;
        const paginated = filtered.slice(startIndex, startIndex + limit);

        return reply.code(200).send({
          data: paginated,
          meta: { page, limit, total },
        });
      } catch (error) {
        return handleWorkManagementError(error, reply);
      }
    },
  );

  // GET SINGLE WORK ITEM
  app.get<{
    Params: { workspaceId: string; workItemId: string };
  }>(
    "/work-items/:workItemId",
    {
      preHandler: [requireWorkspaceRole("VIEWER")],
      schema: getWorkItemSchema,
    },
    async (request, reply) => {
      try {
        const item = await workItemRepository.findById(
          request.params.workspaceId,
          request.params.workItemId,
        );

        if (!item) {
          throw new WorkItemNotFoundError();
        }

        return reply.code(200).send({ data: item });
      } catch (error) {
        return handleWorkManagementError(error, reply);
      }
    },
  );

  // OWN OPEN WORK, IN ALL PROJECTS
  app.get<{ Params: { workspaceId: string } }>(
    "/my-work",
    { schema: getMyWorkSchema },
    async (request) => ({
      data: await describeMyWork(
        {
          projects: projectRepository,
          workItems: workItemRepository,
          workflows: workflowRepository,
        },
        request.params.workspaceId,
        request.auth!.userId,
      ),
    }),
  );

  // WHICH ITEMS A TEXT NAMES
  app.get<{ Params: { workspaceId: string }; Querystring: { keys: string } }>(
    "/item-refs",
    { schema: getItemRefsSchema },
    async (request) => {
      const items = await workItemRepository.findByKeys(
        request.params.workspaceId,
        request.query.keys.split(","),
      );
      // Under the key in the text, which the item may have had in another project.
      return { data: [...items].map(([key, { id, title, projectId }]) => ({ id, key, title, projectId })) };
    },
  );

  // UPDATE WORK ITEM
  app.patch<{
    Params: { workspaceId: string; workItemId: string };
    Body: {
      type?: WorkItemType;
      title?: string;
      description?: string | null;
      priority?: WorkItemPriority;
      isIdea?: boolean;
      isNext?: boolean;
      storyPoints?: number | null;
      dueDate?: string | null;
      assigneeUserId?: string | null;
      teamId?: string | null;
      parentId?: string | null;
      seen?: { title?: string; descriptionVersion?: string; assigneeUserId?: string | null };
    };
  }>(
    "/work-items/:workItemId",
    {
      preHandler: [requireWorkspaceRole("DEVELOPER")],
      schema: updateWorkItemSchema,
    },
    async (request, reply) => {
      const actorUserId = request.auth!.userId;
      try {
        const updated = await workItemService.updateWorkItem({
          workspaceId: request.params.workspaceId,
          workItemId: request.params.workItemId,
          actorUserId,
          type: request.body.type,
          title: request.body.title,
          description: request.body.description,
          priority: request.body.priority,
          storyPoints: request.body.storyPoints,
          dueDate: request.body.dueDate,
          isIdea: request.body.isIdea,
          isNext: request.body.isNext,
          assigneeUserId: request.body.assigneeUserId,
          teamId: request.body.teamId,
          parentId: request.body.parentId,
          seen: request.body.seen,
        });

        return reply.code(200).send({ data: updated });
      } catch (error) {
        return handleWorkManagementError(error, reply);
      }
    },
  );

  // UPDATE WORK ITEM (WITH PROJECT ID)
  app.patch<{
    Params: { workspaceId: string; projectId: string; workItemId: string };
    Body: {
      type?: WorkItemType;
      title?: string;
      description?: string | null;
      priority?: WorkItemPriority;
      isIdea?: boolean;
      isNext?: boolean;
      storyPoints?: number | null;
      dueDate?: string | null;
      assigneeUserId?: string | null;
      teamId?: string | null;
      parentId?: string | null;
      seen?: { title?: string; descriptionVersion?: string; assigneeUserId?: string | null };
    };
  }>(
    "/projects/:projectId/work-items/:workItemId",
    {
      preHandler: [requireWorkspaceRole("DEVELOPER")],
      schema: updateWorkItemSchema,
    },
    async (request, reply) => {
      const actorUserId = request.auth!.userId;
      try {
        const updated = await workItemService.updateWorkItem({
          workspaceId: request.params.workspaceId,
          projectId: request.params.projectId,
          workItemId: request.params.workItemId,
          actorUserId,
          type: request.body.type,
          title: request.body.title,
          description: request.body.description,
          priority: request.body.priority,
          storyPoints: request.body.storyPoints,
          dueDate: request.body.dueDate,
          isIdea: request.body.isIdea,
          isNext: request.body.isNext,
          assigneeUserId: request.body.assigneeUserId,
          teamId: request.body.teamId,
          parentId: request.body.parentId,
          seen: request.body.seen,
        });

        return reply.code(200).send({ data: updated });
      } catch (error) {
        return handleWorkManagementError(error, reply);
      }
    },
  );

  // GET CHILDREN OF WORK ITEM
  app.get<{
    Params: { workspaceId: string; workItemId: string };
  }>(
    "/work-items/:workItemId/children",
    {
      preHandler: [requireWorkspaceRole("VIEWER")],
      schema: getChildrenSchema,
    },
    async (request, reply) => {
      try {
        const parent = await workItemRepository.findById(
          request.params.workspaceId,
          request.params.workItemId,
        );
        if (!parent) {
          throw new WorkItemNotFoundError();
        }

        const children = await workItemRepository.findChildren(
          request.params.workspaceId,
          request.params.workItemId,
        );

        return reply.code(200).send({ data: children });
      } catch (error) {
        return handleWorkManagementError(error, reply);
      }
    },
  );

  // WHAT AN ITEM WAITS FOR
  app.post<{
    Params: { workspaceId: string; workItemId: string };
    Body: { blockerId: string };
  }>(
    "/work-items/:workItemId/blockers",
    { preHandler: [requireWorkspaceRole("DEVELOPER")], schema: addBlockerSchema },
    async (request, reply) => {
      try {
        return {
          data: await workItemService.changeBlocker({
            ...request.params,
            blockerId: request.body.blockerId,
            isBlocked: true,
            actorUserId: request.auth!.userId,
          }),
        };
      } catch (error) {
        return handleWorkManagementError(error, reply);
      }
    },
  );

  app.delete<{ Params: { workspaceId: string; workItemId: string; blockerId: string } }>(
    "/work-items/:workItemId/blockers/:blockerId",
    { preHandler: [requireWorkspaceRole("DEVELOPER")], schema: removeBlockerSchema },
    async (request, reply) => {
      try {
        return {
          data: await workItemService.changeBlocker({
            ...request.params,
            isBlocked: false,
            actorUserId: request.auth!.userId,
          }),
        };
      } catch (error) {
        return handleWorkManagementError(error, reply);
      }
    },
  );

  // GET HISTORY OF WORK ITEM
  app.get<{
    Params: { workspaceId: string; workItemId: string };
  }>(
    "/work-items/:workItemId/history",
    {
      preHandler: [requireWorkspaceRole("VIEWER")],
      schema: getWorkItemHistorySchema,
    },
    async (request, reply) => {
      try {
        const item = await workItemRepository.findById(
          request.params.workspaceId,
          request.params.workItemId,
        );
        if (!item) {
          throw new WorkItemNotFoundError();
        }

        const history = await workItemHistoryRepository.findByWorkItem(
          request.params.workspaceId,
          request.params.workItemId,
        );

        return reply
          .code(200)
          .send({ data: await withPeople(userRepository, history) });
      } catch (error) {
        return handleWorkManagementError(error, reply);
      }
    },
  );

  // TRANSITION WORK ITEM STATE
  app.post<{
    Params: { workspaceId: string; workItemId: string };
    Body: { targetStateId: string };
  }>(
    "/work-items/:workItemId/transition",
    {
      preHandler: [requireWorkspaceRole("DEVELOPER")],
      schema: transitionWorkItemSchema,
    },
    async (request, reply) => {
      const actorUserId = request.auth!.userId;
      try {
        const transitioned = await workItemService.transitionState({
          workspaceId: request.params.workspaceId,
          workItemId: request.params.workItemId,
          actorUserId,
          targetStateId: request.body.targetStateId,
        });

        return reply.code(200).send({ data: transitioned });
      } catch (error) {
        return handleWorkManagementError(error, reply);
      }
    },
  );

  // NOBODY WILL DO IT (DEVELOPER+)
  app.post<{
    Params: { workspaceId: string; workItemId: string };
    Body: { reason?: string };
  }>(
    "/work-items/:workItemId/drop",
    { preHandler: [requireWorkspaceRole("DEVELOPER")], schema: dropWorkItemSchema },
    async (request, reply) => {
      try {
        const { workspaceId, workItemId } = request.params;
        const dropped = await workItemService.dropItem({
          workspaceId,
          workItemId,
          actorUserId: request.auth!.userId,
          reason: request.body.reason,
        });
        return reply.code(200).send({ data: dropped });
      } catch (error) {
        return handleWorkManagementError(error, reply);
      }
    },
  );

  // TO ANOTHER PROJECT (DEVELOPER+)
  app.post<{
    Params: { workspaceId: string; workItemId: string };
    Body: { projectId: string };
  }>(
    "/work-items/:workItemId/project",
    { preHandler: [requireWorkspaceRole("DEVELOPER")], schema: moveToProjectSchema },
    async (request, reply) => {
      try {
        const moved = await workItemService.moveToProject({
          ...request.params,
          actorUserId: request.auth!.userId,
          projectId: request.body.projectId,
        });
        return reply.code(200).send({ data: moved });
      } catch (error) {
        return handleWorkManagementError(error, reply);
      }
    },
  );

  // CHANGE SEVERAL ITEMS AT ONCE (DEVELOPER+)
  app.post<{
    Params: { workspaceId: string; projectId: string };
    Body: {
      itemIds: string[];
      change: ItemsChange;
      seenAssignees?: Record<string, string | null>;
    };
  }>(
    "/projects/:projectId/work-items/change",
    { preHandler: [requireWorkspaceRole("DEVELOPER")], schema: changeWorkItemsSchema },
    async (request, reply) => {
      const { workspaceId, projectId } = request.params;
      if (!(await projectRepository.findById(workspaceId, projectId))) {
        return reply.code(404).send({ error: "PROJECT_NOT_FOUND", message: "Project not found." });
      }
      const result = await itemsChanger.change({
        workspaceId,
        projectId,
        ...request.body,
        actorUserId: request.auth!.userId,
        role: request.workspaceContext!.membership.role,
      });
      return reply.code(200).send({ data: result });
    },
  );

  // DELETE WORK ITEM
  app.delete<{
    Params: { workspaceId: string; projectId: string; workItemId: string };
  }>(
    "/projects/:projectId/work-items/:workItemId",
    {
      preHandler: [requireWorkspaceRole("DEVELOPER")],
      schema: deleteWorkItemSchema,
    },
    async (request, reply) => {
      const actorUserId = request.auth!.userId;

      try {
        await workItemService.deleteWorkItem({
          workspaceId: request.params.workspaceId,
          projectId: request.params.projectId,
          workItemId: request.params.workItemId,
          actorUserId,
        });

        return reply.code(204).send();
      } catch (error) {
        request.log.error(
          {
            err: error,
            workspaceId: request.params.workspaceId,
            projectId: request.params.projectId,
            workItemId: request.params.workItemId,
            actorUserId,
          },
          "Failed to delete work item",
        );

        return handleWorkManagementError(error, reply);
      }
    },
  );

  // --------------------------------------------------------------------------
  // WORKFLOW ENDPOINTS
  // --------------------------------------------------------------------------

  // CREATE WORKFLOW (ADMIN+)
  app.post<{
    Params: { workspaceId: string };
    Body: { name: string; projectId?: string | null; isDefault?: boolean };
  }>(
    "/workflows",
    {
      preHandler: [requireWorkspaceRole("ADMIN")],
      schema: createWorkflowSchema,
    },
    async (request, reply) => {
      try {
        const { workspaceId } = request.params;
        const { projectId } = request.body;
        if (projectId && !(await projectRepository.findById(workspaceId, projectId))) {
          return reply.code(404).send({
            error: "PROJECT_NOT_FOUND",
            message: "Project not found.",
          });
        }
        const workflow = await workflowRepository.createWorkflow({
          workspaceId,
          name: request.body.name,
          projectId,
          isDefault: request.body.isDefault,
        });

        return reply.code(201).send({ data: workflow });
      } catch (error) {
        return handleWorkManagementError(error, reply);
      }
    },
  );

  // LIST WORKFLOWS (VIEWER+)
  app.get<{
    Params: { workspaceId: string };
  }>(
    "/workflows",
    {
      preHandler: [requireWorkspaceRole("VIEWER")],
      schema: listWorkflowsSchema,
    },
    async (request, reply) => {
      try {
        const workflows = await workflowRepository.findWorkflowsByWorkspace(
          request.params.workspaceId,
        );

        return reply.code(200).send({ data: workflows });
      } catch (error) {
        return handleWorkManagementError(error, reply);
      }
    },
  );

  // GET WORKFLOW DETAIL (VIEWER+)
  app.get<{
    Params: { workspaceId: string; workflowId: string };
  }>(
    "/workflows/:workflowId",
    {
      preHandler: [requireWorkspaceRole("VIEWER")],
      schema: getWorkflowSchema,
    },
    async (request, reply) => {
      try {
        const workflow = await workflowRepository.findWorkflowById(
          request.params.workspaceId,
          request.params.workflowId,
        );

        if (!workflow) {
          throw new WorkItemNotFoundError(); // Triggers 404
        }

        const states = await workflowRepository.findStatesByWorkflow(
          workflow.id,
        );
        const transitions = await workflowRepository.findTransitionsByWorkflow(
          workflow.id,
        );

        return reply.code(200).send({
          data: {
            workflow,
            states,
            transitions,
          },
        });
      } catch (error) {
        return handleWorkManagementError(error, reply);
      }
    },
  );

  // ADD "IN REVIEW" (ADMIN+)
  app.post<{
    Params: { workspaceId: string; workflowId: string };
  }>(
    "/workflows/:workflowId/review-state",
    {
      preHandler: [requireWorkspaceRole("ADMIN")],
      schema: addReviewStateSchema,
    },
    async (request, reply) => {
      try {
        const { workspaceId, workflowId } = request.params;
        const workflow = await workflowRepository.findWorkflowById(workspaceId, workflowId);
        if (!workflow) throw new WorkflowNotFoundError();

        await workflowRepository.addReviewState(workflow.id);
        const [states, transitions] = await Promise.all([
          workflowRepository.findStatesByWorkflow(workflow.id),
          workflowRepository.findTransitionsByWorkflow(workflow.id),
        ]);
        return reply.code(200).send({ data: { workflow, states, transitions } });
      } catch (error) {
        return handleWorkManagementError(error, reply);
      }
    },
  );

  // --------------------------------------------------------------------------
  // COMMENTS ENDPOINTS
  // --------------------------------------------------------------------------

  // ADD COMMENT (DEVELOPER+)
  app.post<{
    Params: { workspaceId: string; workItemId: string };
    Body: { content: string; needsAnswer: boolean };
  }>(
    "/work-items/:workItemId/comments",
    {
      preHandler: [requireWorkspaceRole("DEVELOPER")],
      schema: createCommentSchema,
    },
    async (request, reply) => {
      const actorUserId = request.auth!.userId;
      try {
        const comment = await workItemService.addComment({
          workspaceId: request.params.workspaceId,
          workItemId: request.params.workItemId,
          actorUserId,
          content: request.body.content,
          needsAnswer: request.body.needsAnswer,
        });

        const [withAuthor] = await withAuthors(userRepository, [comment]);

        return reply.code(201).send({ data: withAuthor });
      } catch (error) {
        return handleWorkManagementError(error, reply);
      }
    },
  );

  // LIST COMMENTS (VIEWER+)
  app.get<{
    Params: { workspaceId: string; workItemId: string };
  }>(
    "/work-items/:workItemId/comments",
    {
      preHandler: [requireWorkspaceRole("VIEWER")],
      schema: listCommentsSchema,
    },
    async (request, reply) => {
      try {
        const item = await workItemRepository.findById(
          request.params.workspaceId,
          request.params.workItemId,
        );
        if (!item) {
          throw new WorkItemNotFoundError();
        }

        const comments = await commentRepository.findByWorkItem(
          request.params.workspaceId,
          request.params.workItemId,
        );

        return reply
          .code(200)
          .send({ data: await withAuthors(userRepository, comments) });
      } catch (error) {
        return handleWorkManagementError(error, reply);
      }
    },
  );

  // UPDATE COMMENT (DEVELOPER+ / AUTHOR ONLY)
  app.patch<{
    Params: { workspaceId: string; commentId: string };
    Body: { content: string };
  }>(
    "/comments/:commentId",
    {
      preHandler: [requireWorkspaceRole("DEVELOPER")],
      schema: updateCommentSchema,
    },
    async (request, reply) => {
      const actorUserId = request.auth!.userId;
      try {
        const comment = await commentRepository.findById(
          request.params.workspaceId,
          request.params.commentId,
        );

        if (!comment) {
          throw new CommentNotFoundError();
        }

        if (comment.authorUserId !== actorUserId) {
          return reply.code(403).send({
            error: "FORBIDDEN",
            message: "Only the comment author may edit this comment.",
          });
        }

        const updated = await commentRepository.update(
          request.params.workspaceId,
          request.params.commentId,
          request.body.content,
        );

        const [withAuthor] = updated
          ? await withAuthors(userRepository, [updated])
          : [updated];

        return reply.code(200).send({ data: withAuthor });
      } catch (error) {
        return handleWorkManagementError(error, reply);
      }
    },
  );

  // A QUESTION HAS ITS ANSWER (DEVELOPER+)
  app.post<{ Params: { workspaceId: string; commentId: string } }>(
    "/comments/:commentId/answered",
    { preHandler: [requireWorkspaceRole("DEVELOPER")], schema: settleQuestionSchema },
    async (request, reply) => {
      const { workspaceId, commentId } = request.params;
      const settled = await commentRepository.settleQuestion(workspaceId, commentId);
      if (!settled) return handleWorkManagementError(new CommentNotFoundError(), reply);
      const [withAuthor] = await withAuthors(userRepository, [settled]);
      return { data: withAuthor };
    },
  );

  // DELETE COMMENT (AUTHOR / ADMIN / OWNER)
  app.delete<{
    Params: { workspaceId: string; commentId: string };
  }>(
    "/comments/:commentId",
    {
      preHandler: [requireWorkspaceRole("DEVELOPER")],
      schema: deleteCommentSchema,
    },
    async (request, reply) => {
      const actorUserId = request.auth!.userId;
      const userRole = request.workspaceContext!.membership.role;
      try {
        const comment = await commentRepository.findById(
          request.params.workspaceId,
          request.params.commentId,
        );

        if (!comment) {
          throw new CommentNotFoundError();
        }

        const isAuthor = comment.authorUserId === actorUserId;
        const isAdminOrOwner = userRole === "ADMIN" || userRole === "OWNER";

        if (!isAuthor && !isAdminOrOwner) {
          return reply.code(403).send({
            error: "FORBIDDEN",
            message: "Action requires author or workspace administrator role.",
          });
        }

        await commentRepository.delete(
          request.params.workspaceId,
          request.params.commentId,
        );

        return reply.code(204).send();
      } catch (error) {
        return handleWorkManagementError(error, reply);
      }
    },
  );
};