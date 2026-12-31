import type { ProjectTie, WorkItemRepository } from "../repositories/work-item.repository.js";
import type { WorkflowRepository } from "../repositories/workflow.repository.js";
import type { CommentRepository } from "../repositories/comment.repository.js";
import type { WorkItemHistoryRepository } from "../repositories/work-item-history.repository.js";
import type { WorkspaceRepository } from "../../workspaces/workspace.repository.js";
import type { TeamRepository } from "../../workspaces/repositories/team.repository.ts";
import type { ProjectRepository } from "../../projects/project.repository.js";
import type {
  CreateCommentInput,
  CreateWorkItemInput,
  WorkItem,
  WorkItemPriority,
  WorkItemType,
  WorkflowState,
} from "../work-management.types.js";
import { hasMinimumRole, type WorkspaceRole } from "../../workspaces/workspace.types.js";
import {
  changedFields,
  describeChanges,
  historyDetails,
  type ChangedVia,
} from "../history-details.js";
import {
  WorkItemTitleRequiredError,
  WorkItemTypeInvalidError,
  WorkItemHierarchyInvalidError,
  WorkItemHierarchyCycleError,
  WorkItemHasChildrenError,
  WorkItemBlockerInvalidError,
  AssigneeCannotEditError,
  AssigneeChangedError,
  ProjectArchivedError,
  TargetProjectNotFoundError,
  WorkItemTiedToProjectError,
  WorkItemCannotBeIdeaError,
  WorkItemCannotBeNextError,
  WorkItemStartStateInvalidError,
  WorkItemTenantMismatchError,
  WorkItemTextChangedError,
  InvalidStateTransitionError,
  WorkItemAlreadyDoneError,
  WorkItemNotFoundError,
  WorkflowNotFoundError,
  WorkflowStateNotFoundError,
  CommentNotFoundError,
} from "../work-management.errors.js";
import {
  WorkspaceNotFoundError,
  WorkspacePermissionDeniedError,
} from "../../workspaces/workspace.errors.js";

const isUnbegun = (state: WorkflowState | null): boolean =>
  state?.category === "BACKLOG" || state?.category === "UNSTARTED";
const isOver = ({ category }: WorkflowState): boolean =>
  category === "COMPLETED" || category === "CANCELED";

export interface CreateWorkItemParams {
  workspaceId: string;
  projectId: string;
  actorUserId: string;
  type: WorkItemType;
  title: string;
  description?: string | null | undefined;
  parentId?: string | null | undefined;
  workflowId?: string | undefined;
  assigneeUserId?: string | null | undefined;
  teamId?: string | null | undefined;
  priority?: WorkItemPriority | undefined;
  storyPoints?: number | null | undefined;
  /** A day such as 2027-01-31. */
  dueDate?: string | null | undefined;
  /** Written down, but not decided on. */
  isIdea?: boolean | undefined;
  /** The name of the state it is in already. The workflow's first one when left out. */
  stateName?: string | undefined;
  via?: ChangedVia | undefined;
}

export interface TransitionStateParams {
  workspaceId: string;
  workItemId: string;
  actorUserId: string;
  targetStateId: string;
  /** Refuses when the item is in another state by then. */
  fromStateId?: string;
  via?: ChangedVia | undefined;
}

export interface MoveToProjectParams {
  workspaceId: string;
  workItemId: string;
  actorUserId: string;
  projectId: string;
  via?: ChangedVia | undefined;
}

const TIED: Record<ProjectTie, string> = {
  parent: "It belongs to another item: take it out of there first.",
  children: "There are items in it: take them out first.",
  blockers: "It waits for another item, or another one waits for it: take that off first.",
  release: "It is part of a release, which stays with the project.",
  document: "A specification or decision of the project is linked to it.",
  workflow: "The two projects work with different states.",
};

export interface DropItemParams {
  workspaceId: string;
  workItemId: string;
  actorUserId: string;
  /** Kept as a comment. */
  reason?: string | undefined;
  via?: ChangedVia | undefined;
  byAssistant?: boolean;
  assistantName?: string | null;
}

export interface AddCommentParams {
  workspaceId: string;
  workItemId: string;
  actorUserId: string;
  content: string;
  byAssistant?: boolean;
  assistantName?: string | null;
  /** Asks for an answer. The item then waits for somebody until there is one. */
  needsAnswer?: boolean;
  /** For an assistant that passes on an answer. What a person writes always is one. */
  isAnswer?: boolean;
}

export interface DeleteWorkItemParams {
  workspaceId: string;
  projectId: string;
  workItemId: string;
  actorUserId: string;
}

export interface UpdateWorkItemParams {
  workspaceId: string;
  projectId?: string | undefined;
  workItemId: string;
  actorUserId: string;
  /** Checked together with the parent, so send both when both change. */
  type?: WorkItemType | undefined;
  title?: string | undefined;
  description?: string | null | undefined;
  priority?: WorkItemPriority | undefined;
  storyPoints?: number | null | undefined;
  /** A day such as 2027-01-31. */
  dueDate?: string | null | undefined;
  /** Written down, but not decided on. */
  isIdea?: boolean | undefined;
  /** Wanted before everything else that nobody has begun, until it is begun. */
  isNext?: boolean | undefined;
  assigneeUserId?: string | null | undefined;
  teamId?: string | null | undefined;
  parentId?: string | null | undefined;
  /**
   * What the writer had in front of them. If one of them changed since, the save is
   * refused instead of replacing what nobody saw.
   */
  seen?:
    | {
        title?: string | undefined;
        descriptionVersion?: string | undefined;
        assigneeUserId?: string | null | undefined;
      }
    | undefined;
  via?: ChangedVia | undefined;
}

export interface ChangeBlockerParams {
  workspaceId: string;
  workItemId: string;
  /** The item it waits for, of the same project. */
  blockerId: string;
  /** False when it no longer waits for it. */
  isBlocked: boolean;
  actorUserId: string;
  via?: ChangedVia | undefined;
}

export class WorkItemService {
  constructor(
    private readonly workItemRepo: WorkItemRepository,
    private readonly workflowRepo: WorkflowRepository,
    private readonly workspaceRepo: WorkspaceRepository,
    private readonly projectRepo: ProjectRepository,
    private readonly teamRepo?: TeamRepository | undefined,
    private readonly commentRepo?: CommentRepository | undefined,
    private readonly historyRepo?: WorkItemHistoryRepository | undefined,
  ) {}

  private async assertActorWorkspaceMember(
    workspaceId: string,
    actorUserId: string,
  ) {
    const membership = await this.workspaceRepo.findMembership(
      workspaceId,
      actorUserId,
    );
    if (!membership) {
      throw new WorkspaceNotFoundError();
    }
    return membership;
  }

  async createWorkItem(params: CreateWorkItemParams): Promise<WorkItem> {
    const actorMembership = await this.assertActorWorkspaceMember(
      params.workspaceId,
      params.actorUserId,
    );

    if (actorMembership.role === "VIEWER") {
      throw new WorkspacePermissionDeniedError(
        "Action requires DEVELOPER or higher role.",
      );
    }

    if (!params.title || params.title.trim().length === 0) {
      throw new WorkItemTitleRequiredError();
    }

    // Verify project belongs to workspace
    const project = await this.projectRepo.findById(
      params.workspaceId,
      params.projectId,
    );
    if (!project) {
      throw new WorkItemTenantMismatchError("Project not found in this workspace.");
    }
    if (project.status === "ARCHIVED") throw new ProjectArchivedError();

    // Determine workflow
    let workflowId = params.workflowId;
    if (!workflowId) {
      let defaultWorkflow = await this.workflowRepo.findDefaultWorkflow(
        params.workspaceId,
      );
      if (!defaultWorkflow) {
        defaultWorkflow = await this.workflowRepo.createWorkflow({
          workspaceId: params.workspaceId,
          name: "Default Workflow",
          isDefault: true,
        });
      }
      workflowId = defaultWorkflow.id;
    } else {
      const workflow = await this.workflowRepo.findWorkflowById(
        params.workspaceId,
        workflowId,
      );
      if (!workflow) {
        throw new WorkflowNotFoundError();
      }
    }

    const initialState = await this.workflowRepo.findInitialState(workflowId);
    if (!initialState) {
      throw new WorkflowStateNotFoundError();
    }
    const state = params.stateName
      ? await this.findStartState(initialState, params.stateName, actorMembership.role)
      : initialState;
    if (params.isIdea && state.id !== initialState.id) {
      throw new WorkItemCannotBeIdeaError(`it is in ${state.name} already.`);
    }

    // Validate parent relationship & hierarchy invariants
    if (params.parentId) {
      await this.validateParentHierarchy({
        workspaceId: params.workspaceId,
        projectId: params.projectId,
        childType: params.type,
        parentId: params.parentId,
      });
    } else {
      if (params.type === "FEATURE") {
        throw new WorkItemHierarchyInvalidError("FEATURE must have an EPIC parent.");
      }
    }

    if (params.assigneeUserId) {
      await this.assertCanBeAssigned(params.workspaceId, params.assigneeUserId);
    }

    // Validate team if provided
    if (params.teamId && this.teamRepo) {
      const team = await this.teamRepo.findById(params.workspaceId, params.teamId);
      if (!team) {
        throw new WorkItemTenantMismatchError("Team not found in this workspace.");
      }
    }

    // Last, once nothing else can refuse the item. If the insert still fails the
    // number is skipped, which is fine: numbers must be unique, not gapless.
    const number = await this.projectRepo.allocateItemNumber(
      params.workspaceId,
      params.projectId,
    );
    if (number === null) {
      throw new WorkItemTenantMismatchError("Project not found in this workspace.");
    }

    const workItem = await this.workItemRepo.create({
      workspaceId: params.workspaceId,
      projectId: params.projectId,
      projectKey: project.key,
      number,
      type: params.type,
      title: params.title,
      description: params.description,
      parentId: params.parentId,
      workflowId,
      workflowStateId: state.id,
      assigneeUserId: params.assigneeUserId,
      teamId: params.teamId,
      reporterUserId: params.actorUserId,
      priority: params.priority ?? "MEDIUM",
      storyPoints: params.storyPoints,
      dueDate: params.dueDate,
      ideaSince: params.isIdea ? new Date().toISOString() : null,
      completedAt: isOver(state) ? new Date().toISOString() : null,
    });

    if (this.historyRepo) {
      await this.historyRepo.create({
        workspaceId: params.workspaceId,
        workItemId: workItem.id,
        actorUserId: params.actorUserId,
        action: "CREATED",
        toStateId: state.id,
        toAssigneeUserId: workItem.assigneeUserId,
        metadataJson: historyDetails(params.via, [
          ...(workItem.ideaSince ? [{ field: "idea" as const, to: true }] : []),
          ...(state.id === initialState.id ? [] : [{ field: "state" as const, to: state.name }]),
        ]),
      });
    }

    return workItem;
  }

  private async assertCanBeAssigned(workspaceId: string, userId: string): Promise<void> {
    const membership = await this.workspaceRepo.findMembership(workspaceId, userId);
    if (!membership) {
      throw new WorkItemTenantMismatchError(
        "Assignee user is not an active member of this workspace.",
      );
    }
    if (membership.role === "VIEWER") throw new AssigneeCannotEditError();
  }

  /**
   * Work that was begun or finished before anyone wrote it down starts where it is. Only
   * where this person could have moved it from the first state, step by step.
   */
  private async findStartState(
    initial: WorkflowState,
    name: string,
    role: WorkspaceRole,
  ): Promise<WorkflowState> {
    const [states, transitions] = await Promise.all([
      this.workflowRepo.findStatesByWorkflow(initial.workflowId),
      this.workflowRepo.findTransitionsByWorkflow(initial.workflowId),
    ]);
    const wanted = name.trim().toLowerCase();
    const target = states.find((state) => state.name.trim().toLowerCase() === wanted);
    if (!target) {
      throw new WorkItemStartStateInvalidError(
        `There is no state "${name}". The states are ${states.map((state) => state.name).join(", ")}.`,
      );
    }

    const reachable = new Set([initial.id]);
    for (const from of reachable) {
      for (const { fromStateId, toStateId, requiredRole } of transitions) {
        if (fromStateId === from && (!requiredRole || hasMinimumRole(role, requiredRole))) {
          reachable.add(toStateId);
        }
      }
    }
    if (!reachable.has(target.id)) {
      throw new WorkItemStartStateInvalidError(
        `You cannot bring work from ${initial.name} to ${target.name} here, so it cannot start there either.`,
      );
    }
    return target;
  }

  private async assertCanBeIdea(item: WorkItem): Promise<void> {
    const [state, children] = await Promise.all([
      this.workflowRepo.findStateById(item.workflowId, item.workflowStateId),
      this.workItemRepo.findChildren(item.workspaceId, item.id),
    ]);
    if (!isUnbegun(state)) {
      throw new WorkItemCannotBeIdeaError(`it is in ${state?.name ?? "another state"} already.`);
    }
    if (children.length > 0) {
      throw new WorkItemCannotBeIdeaError("there are items in it.");
    }
  }

  private async assertCanBeNext(item: WorkItem): Promise<void> {
    const [state, children] = await Promise.all([
      this.workflowRepo.findStateById(item.workflowId, item.workflowStateId),
      this.workItemRepo.findChildren(item.workspaceId, item.id),
    ]);
    if (!isUnbegun(state)) {
      throw new WorkItemCannotBeNextError(`it is in ${state?.name ?? "another state"} already.`);
    }
    // It then only groups them, and is on no list of what to do.
    if (children.some(({ ideaSince }) => ideaSince === null)) {
      throw new WorkItemCannotBeNextError("there are items in it. Choose one of those.");
    }
  }

  /** Everything in the item has to fit into one of the new type as well. */
  private async assertCanHoldItsItems(item: WorkItem, type: WorkItemType): Promise<void> {
    if (type === "EPIC") return;
    const children = await this.workItemRepo.findChildren(item.workspaceId, item.id);
    const misfit = children.find((child) => type !== "FEATURE" || child.type === "FEATURE");
    if (misfit) {
      throw new WorkItemHierarchyInvalidError(
        `${misfit.key} is in ${item.key}, and a ${type} cannot hold a ${misfit.type}. Move it out first.`,
      );
    }
  }

  private async validateParentHierarchy(params: {
    workspaceId: string;
    projectId: string;
    childType: WorkItemType;
    parentId: string;
    childId?: string | undefined;
  }) {
    const parent = await this.workItemRepo.findById(
      params.workspaceId,
      params.parentId,
    );

    if (!parent) {
      throw new WorkItemHierarchyInvalidError("Parent work item not found in workspace.");
    }

    if (parent.projectId !== params.projectId) {
      throw new WorkItemTenantMismatchError("Parent work item belongs to a different project.");
    }

    // Work inside something nobody decided to do would be counted, but not shown.
    if (parent.ideaSince) {
      throw new WorkItemHierarchyInvalidError(
        `${parent.key} is still an idea. Make it real work before adding to it.`,
      );
    }

    // Cycle Prevention Check (Self-parenting & Indirect cycle)
    if (params.childId) {
      if (params.parentId === params.childId) {
        throw new WorkItemHierarchyCycleError();
      }
      const ancestors = await this.workItemRepo.findAncestors(
        params.workspaceId,
        params.parentId,
      );
      if (ancestors.some((ancestor) => ancestor.id === params.childId)) {
        throw new WorkItemHierarchyCycleError();
      }
    }

    // Specific V2.1 Hierarchy Depth Rules:
    // EPIC: parentId MUST be null
    if (params.childType === "EPIC") {
      throw new WorkItemHierarchyInvalidError("EPIC cannot have a parent item.");
    }

    // FEATURE: parent MUST be EPIC
    if (params.childType === "FEATURE") {
      if (parent.type !== "EPIC") {
        throw new WorkItemHierarchyInvalidError("FEATURE parent must be an EPIC.");
      }
    }

    // TASK: parent MAY be EPIC or FEATURE. No TASK under TASK in V2.1
    if (params.childType === "TASK") {
      if (parent.type !== "EPIC" && parent.type !== "FEATURE") {
        throw new WorkItemHierarchyInvalidError(
          "TASK parent must be an EPIC or a FEATURE. Sub-tasks under TASK are not permitted.",
        );
      }
    }

    // BUG: parent MAY be EPIC or FEATURE. No BUG as parent.
    if (params.childType === "BUG") {
      if (parent.type !== "EPIC" && parent.type !== "FEATURE") {
        throw new WorkItemHierarchyInvalidError("BUG parent must be an EPIC or a FEATURE.");
      }
    }
  }

  async transitionState(params: TransitionStateParams): Promise<WorkItem> {
    const actorMembership = await this.assertActorWorkspaceMember(
      params.workspaceId,
      params.actorUserId,
    );

    const workItem = await this.workItemRepo.findById(
      params.workspaceId,
      params.workItemId,
    );
    if (!workItem) {
      throw new WorkItemNotFoundError();
    }

    const currentStateId = workItem.workflowStateId;
    const { fromStateId } = params;
    if (fromStateId !== undefined && currentStateId !== fromStateId) {
      throw new InvalidStateTransitionError(currentStateId, params.targetStateId);
    }
    if (currentStateId === params.targetStateId) {
      if (!workItem.ideaSince) return workItem; // Already in target state
      const { workspaceId, workItemId, actorUserId, via } = params;
      return this.updateWorkItem({ workspaceId, workItemId, actorUserId, isIdea: false, via });
    }

    const transition = await this.workflowRepo.findTransition(
      workItem.workflowId,
      currentStateId,
      params.targetStateId,
    );

    if (!transition) {
      throw new InvalidStateTransitionError(currentStateId, params.targetStateId);
    }

    if (transition.requiredRole) {
      const hierarchy: Record<string, number> = {
        OWNER: 4,
        ADMIN: 3,
        DEVELOPER: 2,
        VIEWER: 1,
      };
      if ((hierarchy[actorMembership.role] ?? 0) < (hierarchy[transition.requiredRole] ?? 0)) {
        throw new WorkspacePermissionDeniedError(
          `State transition requires ${transition.requiredRole} role.`,
        );
      }
    }

    const targetState = await this.workflowRepo.findStateById(
      workItem.workflowId,
      params.targetStateId,
    );
    if (!targetState) {
      throw new WorkflowStateNotFoundError();
    }

    const completedAt = isOver(targetState) ? new Date().toISOString() : null;

    const updated = await this.workItemRepo.update(
      params.workspaceId,
      params.workItemId,
      {
        workflowStateId: params.targetStateId,
        completedAt,
        // Whoever moves an idea has decided on it, a commit that names it too.
        ideaSince: null,
        // Begun or over, it is not what comes next any more, also when it is taken back.
        ...(!isUnbegun(targetState) && { nextSince: null }),
      },
      fromStateId === undefined ? {} : { workflowStateId: fromStateId },
    );

    if (!updated && fromStateId !== undefined) {
      throw new InvalidStateTransitionError(fromStateId, params.targetStateId);
    }
    if (!updated) {
      throw new WorkItemNotFoundError();
    }

    if (this.historyRepo) {
      await this.historyRepo.create({
        workspaceId: params.workspaceId,
        workItemId: updated.id,
        actorUserId: params.actorUserId,
        action: "TRANSITIONED",
        fromStateId: currentStateId,
        toStateId: params.targetStateId,
        metadataJson: historyDetails(params.via),
      });
    }

    return updated;
  }

  /**
   * Takes an item on its own to another project. It gets a key of that project, and the one
   * it had goes on finding it. Whatever only works inside one project keeps it where it is.
   */
  async moveToProject(params: MoveToProjectParams): Promise<WorkItem> {
    const { workspaceId, workItemId } = params;
    const { role } = await this.assertActorWorkspaceMember(workspaceId, params.actorUserId);
    if (role === "VIEWER") {
      throw new WorkspacePermissionDeniedError("Action requires DEVELOPER or higher role.");
    }
    const [item, target] = await Promise.all([
      this.workItemRepo.findById(workspaceId, workItemId),
      this.projectRepo.findById(workspaceId, params.projectId),
    ]);
    if (!item) throw new WorkItemNotFoundError();
    if (!target) throw new TargetProjectNotFoundError();
    if (item.projectId === target.id) return item;
    if (target.status === "ARCHIVED") throw new ProjectArchivedError();

    const refuseIfTied = async (): Promise<void> => {
      const ties = await this.workItemRepo.findTiesToProject(workspaceId, workItemId, target.id);
      if (ties.length > 0) throw new WorkItemTiedToProjectError(ties.map((tie) => TIED[tie]));
    };
    // Asked first, so that a refusal does not use up a number.
    await refuseIfTied();
    const source = await this.projectRepo.findById(workspaceId, item.projectId);
    const number = await this.projectRepo.allocateItemNumber(workspaceId, target.id);
    if (!source || number === null) throw new TargetProjectNotFoundError();

    const moved = await this.workItemRepo.moveToProject({
      workspaceId,
      workItemId,
      fromProjectId: source.id,
      to: { projectId: target.id, projectKey: target.key, number },
    });
    if (!moved) {
      await refuseIfTied();
      // Somebody else moved or deleted it just now.
      throw new WorkItemNotFoundError();
    }

    await this.historyRepo?.create({
      workspaceId,
      workItemId,
      actorUserId: params.actorUserId,
      action: "UPDATED",
      metadataJson: historyDetails(params.via, [
        { field: "project", from: `${source.name} (${item.key})`, to: `${target.name} (${moved.key})` },
      ]),
    });
    return moved;
  }

  /** Nobody will do it any more. It stays readable, with the reason, and can be taken up again. */
  async dropItem({ reason, via, byAssistant, assistantName, ...target }: DropItemParams): Promise<WorkItem> {
    const { workspaceId, workItemId, actorUserId } = target;
    const { role } = await this.assertActorWorkspaceMember(workspaceId, actorUserId);
    if (role === "VIEWER") {
      throw new WorkspacePermissionDeniedError("Action requires DEVELOPER or higher role.");
    }
    const item = await this.workItemRepo.findById(workspaceId, workItemId);
    if (!item) throw new WorkItemNotFoundError();
    // Asked first, so that a refusal leaves the workflow as it is.
    const state = await this.workflowRepo.findStateById(item.workflowId, item.workflowStateId);
    if (state?.category === "COMPLETED") throw new WorkItemAlreadyDoneError(item.key);

    const { id: targetStateId } = await this.workflowRepo.ensureDroppedState(item.workflowId);
    if (item.workflowStateId === targetStateId) return item;
    const dropped = await this.transitionState({ ...target, targetStateId, via });
    if (reason?.trim()) {
      await this.addComment({
        ...target,
        content: reason,
        byAssistant: byAssistant ?? false,
        assistantName: assistantName ?? null,
      });
    }
    return dropped;
  }

  async addComment(params: AddCommentParams) {
    const actorMembership = await this.assertActorWorkspaceMember(
      params.workspaceId,
      params.actorUserId,
    );

    if (actorMembership.role === "VIEWER") {
      throw new WorkspacePermissionDeniedError(
        "Action requires DEVELOPER or higher role.",
      );
    }

    const workItem = await this.workItemRepo.findById(
      params.workspaceId,
      params.workItemId,
    );
    if (!workItem) {
      throw new WorkItemNotFoundError();
    }

    if (!params.content || params.content.trim().length === 0) {
      throw new Error("Comment content cannot be empty.");
    }

    if (!this.commentRepo) {
      throw new Error("Comment repository not attached.");
    }

    const comment = await this.commentRepo.create({
      workspaceId: params.workspaceId,
      workItemId: params.workItemId,
      authorUserId: params.actorUserId,
      content: params.content,
      byAssistant: params.byAssistant ?? false,
      assistantName: params.assistantName ?? null,
      needsAnswer: params.needsAnswer ?? false,
    });

    if (!params.byAssistant || params.isAnswer) {
      await this.commentRepo.settleQuestions(params.workspaceId, params.workItemId, {
        except: comment.id,
        // Adding to one's own question does not answer it.
        askedBy: params.byAssistant ? null : params.actorUserId,
      });
    }

    if (this.historyRepo) {
      await this.historyRepo.create({
        workspaceId: params.workspaceId,
        workItemId: params.workItemId,
        actorUserId: params.actorUserId,
        action: "COMMENTED",
      });
    }

    return comment;
  }

  /** Says that one item waits for another, or no longer does. It stops nobody from moving it. */
  async changeBlocker(params: ChangeBlockerParams): Promise<WorkItem> {
    const { workspaceId, workItemId, blockerId } = params;
    const membership = await this.assertActorWorkspaceMember(workspaceId, params.actorUserId);
    if (membership.role === "VIEWER") {
      throw new WorkspacePermissionDeniedError("Action requires DEVELOPER or higher role.");
    }

    const [item, blocker] = await Promise.all([
      this.workItemRepo.findById(workspaceId, workItemId),
      this.workItemRepo.findById(workspaceId, blockerId),
    ]);
    if (!item || !blocker) throw new WorkItemNotFoundError();
    if (item.projectId !== blocker.projectId) {
      throw new WorkItemBlockerInvalidError(
        "An item can only be blocked by another item of its own project.",
      );
    }

    const pair = { workspaceId, projectId: item.projectId, workItemId, blockerId };
    const isChanged = params.isBlocked
      ? await this.workItemRepo.addBlocker(pair)
      : await this.workItemRepo.removeBlocker(pair);
    if (!isChanged) return item;

    const name = `${blocker.key} ${blocker.title}`;
    await this.historyRepo?.create({
      workspaceId,
      workItemId,
      actorUserId: params.actorUserId,
      action: "UPDATED",
      metadataJson: historyDetails(params.via, [
        {
          field: "blockedBy",
          from: params.isBlocked ? null : name,
          to: params.isBlocked ? name : null,
        },
      ]),
    });
    return (await this.workItemRepo.findById(workspaceId, workItemId)) ?? item;
  }

  async deleteWorkItem(params: DeleteWorkItemParams): Promise<void> {
    const actorMembership = await this.assertActorWorkspaceMember(
      params.workspaceId,
      params.actorUserId,
    );

    if (actorMembership.role === "VIEWER") {
      throw new WorkspacePermissionDeniedError(
        "Action requires DEVELOPER or higher role.",
      );
    }

    const project = await this.projectRepo.findById(
      params.workspaceId,
      params.projectId,
    );

    if (!project) {
      throw new WorkItemTenantMismatchError(
        "Project not found in this workspace.",
      );
    }

    const workItem = await this.workItemRepo.findById(
      params.workspaceId,
      params.workItemId,
    );

    if (!workItem) {
      throw new WorkItemNotFoundError();
    }

    if (workItem.projectId !== params.projectId) {
      throw new WorkItemTenantMismatchError(
        "Work item belongs to a different project.",
      );
    }

    const children = await this.workItemRepo.findChildren(
      params.workspaceId,
      params.workItemId,
    );

    if (children.length > 0) {
      throw new WorkItemHasChildrenError();
    }

    const deleted = await this.workItemRepo.delete(
      params.workspaceId,
      params.workItemId,
    );

    if (!deleted) {
      throw new WorkItemNotFoundError();
    }
  }

  async updateWorkItem(params: UpdateWorkItemParams): Promise<WorkItem> {
    const actorMembership = await this.assertActorWorkspaceMember(
      params.workspaceId,
      params.actorUserId,
    );

    if (actorMembership.role === "VIEWER") {
      throw new WorkspacePermissionDeniedError(
        "Action requires DEVELOPER or higher role.",
      );
    }

    const existing = await this.workItemRepo.findById(
      params.workspaceId,
      params.workItemId,
    );

    if (!existing) {
      throw new WorkItemNotFoundError();
    }

    if (params.projectId && existing.projectId !== params.projectId) {
      throw new WorkItemTenantMismatchError(
        "Work item belongs to a different project.",
      );
    }

    if (params.title !== undefined) {
      if (!params.title || params.title.trim().length === 0) {
        throw new WorkItemTitleRequiredError();
      }
    }

    // Whoever has it already may have left or become a viewer since.
    if (params.assigneeUserId && params.assigneeUserId !== existing.assigneeUserId) {
      await this.assertCanBeAssigned(params.workspaceId, params.assigneeUserId);
    }

    if (params.teamId && this.teamRepo) {
      const team = await this.teamRepo.findById(params.workspaceId, params.teamId);
      if (!team) {
        throw new WorkItemTenantMismatchError("Team not found in this workspace.");
      }
    }

    const type = params.type ?? existing.type;
    const isNewType = type !== existing.type;
    if (isNewType) await this.assertCanHoldItsItems(existing, type);

    if (params.parentId !== undefined || isNewType) {
      const parentId = params.parentId === undefined ? existing.parentId : params.parentId;
      if (parentId === null) {
        if (type === "FEATURE") {
          throw new WorkItemHierarchyInvalidError("FEATURE must have an EPIC parent.");
        }
      } else {
        await this.validateParentHierarchy({
          workspaceId: params.workspaceId,
          projectId: existing.projectId,
          childType: type,
          parentId,
          childId: existing.id,
        });
      }
    }

    const sent: Partial<typeof existing> = {};
    if (params.type !== undefined) sent.type = params.type;
    if (params.title !== undefined) sent.title = params.title.trim();
    if (params.description !== undefined) sent.description = params.description;
    if (params.priority !== undefined) sent.priority = params.priority;
    if (params.storyPoints !== undefined) sent.storyPoints = params.storyPoints;
    if (params.dueDate !== undefined) sent.dueDate = params.dueDate;
    if (params.assigneeUserId !== undefined) sent.assigneeUserId = params.assigneeUserId;
    if (params.teamId !== undefined) sent.teamId = params.teamId;
    if (params.parentId !== undefined) sent.parentId = params.parentId;

    if (params.isIdea !== undefined && params.isIdea !== (existing.ideaSince !== null)) {
      if (params.isIdea) await this.assertCanBeIdea(existing);
      sent.ideaSince = params.isIdea ? new Date().toISOString() : null;
      if (params.isIdea) sent.nextSince = null;
    }
    if (params.isNext && (params.isIdea ?? existing.ideaSince !== null)) {
      throw new WorkItemCannotBeNextError("it is only an idea. Make it real work first.");
    }
    if (params.isNext !== undefined && params.isNext !== (existing.nextSince !== null)) {
      if (params.isNext) await this.assertCanBeNext(existing);
      sent.nextSince = params.isNext ? new Date().toISOString() : null;
    }

    const updates = changedFields(existing, sent);
    if (Object.keys(updates).length === 0) return existing;

    const { seen } = params;
    if (
      updates.title !== undefined &&
      seen?.title !== undefined &&
      seen.title !== existing.title
    ) {
      throw new WorkItemTextChangedError("title", existing);
    }
    if (
      updates.description !== undefined &&
      seen?.descriptionVersion !== undefined &&
      seen.descriptionVersion !== existing.descriptionVersion
    ) {
      throw new WorkItemTextChangedError("description", existing);
    }
    if (
      updates.assigneeUserId !== undefined &&
      seen?.assigneeUserId !== undefined &&
      seen.assigneeUserId !== existing.assigneeUserId
    ) {
      throw new AssigneeChangedError(existing);
    }

    const updated = await this.workItemRepo.update(
      params.workspaceId,
      params.workItemId,
      updates,
      {
        ...(updates.title !== undefined && { title: existing.title }),
        ...(updates.description !== undefined && {
          description: existing.description,
        }),
        // The history names both, so it has to be the one who had it.
        ...(updates.assigneeUserId !== undefined && {
          assigneeUserId: existing.assigneeUserId,
        }),
        // It may have been started since it was read.
        ...((updates.ideaSince || updates.nextSince) && {
          workflowStateId: existing.workflowStateId,
        }),
        // The two were checked against each other as they were read.
        ...((updates.type !== undefined || updates.parentId !== undefined) && {
          type: existing.type,
          parentId: existing.parentId,
        }),
      },
    );

    if (!updated) {
      const current = await this.workItemRepo.findById(
        params.workspaceId,
        params.workItemId,
      );
      if (!current) throw new WorkItemNotFoundError();
      if (updates.ideaSince && current.workflowStateId !== existing.workflowStateId) {
        throw new WorkItemCannotBeIdeaError("someone moved it a moment ago.");
      }
      if (updates.nextSince && current.workflowStateId !== existing.workflowStateId) {
        throw new WorkItemCannotBeNextError("someone moved it a moment ago.");
      }
      if (current.type !== existing.type || current.parentId !== existing.parentId) {
        throw new WorkItemHierarchyInvalidError(
          `Someone changed the type of ${current.key} or what it belongs to a moment ago. Look at it again.`,
        );
      }
      if (
        updates.assigneeUserId !== undefined &&
        current.assigneeUserId !== existing.assigneeUserId
      ) {
        throw new AssigneeChangedError(current);
      }
      throw new WorkItemTextChangedError(
        current.title !== existing.title ? "title" : "description",
        current,
      );
    }

    if (this.historyRepo) {
      await this.historyRepo.create({
        workspaceId: params.workspaceId,
        workItemId: updated.id,
        actorUserId: params.actorUserId,
        action: "UPDATED",
        ...(updates.assigneeUserId !== undefined && {
          fromAssigneeUserId: existing.assigneeUserId,
          toAssigneeUserId: updates.assigneeUserId,
        }),
        metadataJson: historyDetails(
          params.via,
          await describeChanges(existing, updates, {
            ofTeam: async (id) =>
              (await this.teamRepo?.findById(params.workspaceId, id))?.name ?? null,
            ofItem: async (id) => {
              const item = await this.workItemRepo.findById(params.workspaceId, id);
              return item && `${item.key} ${item.title}`;
            },
          }),
        ),
      });
    }

    return updated;
  }
}