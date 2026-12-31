import type { ArchitectureDecisionRepository } from "../architecture/repositories/architecture.repository.js";
import type { UserRepository } from "../auth/repositories/user.repository.js";
import type { ProjectRepository } from "../projects/project.repository.js";
import type { WorkItemRepository } from "../work-management/repositories/work-item.repository.js";
import { REVIEW_STATE, type WorkflowRepository } from "../work-management/repositories/workflow.repository.js";
import { resolvePeople } from "../work-management/work-management.people.js";
import type {
  WorkItem,
  WorkItemPriority,
  WorkItemType,
} from "../work-management/work-management.types.js";
import { hasMinimumRole, type WorkspaceRole } from "../workspaces/workspace.types.js";

export interface WaitingItem {
  id: string;
  key: string;
  type: WorkItemType;
  title: string;
  priority: WorkItemPriority;
  dueDate: string | null;
  assignee: string | null;
  project: { id: string; name: string };
}

/** What stands still until this person does something, in every project in use. */
export interface Waiting {
  /** Work in the state In Review, whoever did it. The one untouched longest first. */
  reviews: WaitingItem[];
  /**
   * Open work with a due date behind us or soon, given to this person or to nobody.
   * Which day it is depends on where the reader is, so nothing here is called late.
   */
  dated: WaitingItem[];
  /** Proposed, and neither accepted nor rejected yet. Only an admin can do that. */
  decisions: { id: string; title: string; project: { id: string; name: string } | null }[];
}

export const WAITING_LIMIT = 50;
/** One more than the week a reader is shown: their day can be ahead of the server's. */
const AHEAD_DAYS = 8;
const DAY_MS = 24 * 60 * 60 * 1000;

export async function describeWaiting(
  deps: {
    projects: Pick<ProjectRepository, "findAllByWorkspaceId">;
    workItems: Pick<WorkItemRepository, "findByWorkspace">;
    workflows: Pick<WorkflowRepository, "findStatesByWorkflow">;
    adrs: Pick<ArchitectureDecisionRepository, "findByStatus">;
    users: Pick<UserRepository, "findById">;
  },
  { workspaceId, userId, role }: { workspaceId: string; userId: string; role: WorkspaceRole },
): Promise<Waiting> {
  // Someone who can only look cannot do any of it.
  if (!hasMinimumRole(role, "DEVELOPER")) return { reviews: [], dated: [], decisions: [] };

  const [projects, items, proposed] = await Promise.all([
    deps.projects.findAllByWorkspaceId(workspaceId),
    deps.workItems.findByWorkspace(workspaceId),
    hasMinimumRole(role, "ADMIN")
      ? deps.adrs.findByStatus(workspaceId, "PROPOSED", WAITING_LIMIT)
      : [],
  ]);
  const inUse = new Map(
    projects
      .filter(({ status }) => status !== "ARCHIVED")
      .map(({ id, name }) => [id, { id, name }]),
  );
  const workflowIds = [...new Set(items.map(({ workflowId }) => workflowId))];
  const states = new Map(
    (await Promise.all(workflowIds.map((id) => deps.workflows.findStatesByWorkflow(id))))
      .flat()
      .map((state) => [state.id, state]),
  );
  const open = items.filter(
    ({ projectId, ideaSince, workflowStateId }) =>
      inUse.has(projectId) &&
      ideaSince === null &&
      !["COMPLETED", "CANCELED"].includes(states.get(workflowStateId)?.category ?? ""),
  );

  const isInReview = (item: WorkItem) => states.get(item.workflowStateId)?.name === REVIEW_STATE;
  const reviews = open
    .filter(isInReview)
    .sort((a, b) => Date.parse(a.updatedAt) - Date.parse(b.updatedAt))
    .slice(0, WAITING_LIMIT);
  const until = new Date(Date.now() + AHEAD_DAYS * DAY_MS).toISOString().slice(0, 10);
  const dated = open
    .filter(
      (item) =>
        item.dueDate !== null &&
        item.dueDate <= until &&
        !isInReview(item) &&
        (item.assigneeUserId === null || item.assigneeUserId === userId),
    )
    // Written this way, days sort like text.
    .sort((a, b) => a.dueDate!.localeCompare(b.dueDate!) || a.key.localeCompare(b.key))
    .slice(0, WAITING_LIMIT);

  const people = await resolvePeople(
    deps.users,
    [...reviews, ...dated].map(({ assigneeUserId }) => assigneeUserId).filter((id) => id !== null),
  );
  const inShort = (item: WorkItem): WaitingItem => ({
    id: item.id,
    key: item.key,
    type: item.type,
    title: item.title,
    priority: item.priority,
    dueDate: item.dueDate,
    assignee: people.get(item.assigneeUserId ?? "")?.displayName ?? null,
    project: inUse.get(item.projectId)!,
  });
  return {
    reviews: reviews.map(inShort),
    dated: dated.map(inShort),
    decisions: proposed
      .filter(({ projectId }) => projectId === null || inUse.has(projectId))
      .map(({ id, title, projectId }) => ({
        id,
        title,
        project: projectId === null ? null : inUse.get(projectId)!,
      })),
  };
}
