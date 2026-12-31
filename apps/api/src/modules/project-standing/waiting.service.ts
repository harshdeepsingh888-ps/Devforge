import type { ArchitectureDecisionRepository } from "../architecture/repositories/architecture.repository.js";
import type { UserRepository } from "../auth/repositories/user.repository.js";
import type { ProjectRepository } from "../projects/project.repository.js";
import type { WorkItemRepository } from "../work-management/repositories/work-item.repository.js";
import type { CommentRepository } from "../work-management/repositories/comment.repository.js";
import { REVIEW_STATE, type WorkflowRepository } from "../work-management/repositories/workflow.repository.js";
import { resolvePeople } from "../work-management/work-management.people.js";
import type {
  Comment,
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

export interface WaitingQuestion {
  id: string;
  /** The beginning of it. */
  text: string;
  by: string | null;
  byAssistant: boolean;
  assistantName: string | null;
  at: string;
  item: WaitingItem;
}

/** What stands still until this person does something, in every project in use. */
export interface Waiting {
  /** Asked on open work and not answered yet, the oldest first. */
  questions: WaitingQuestion[];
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
/** Looked through for those that are meant for this person. */
const QUESTIONS_READ = 300;
const QUESTION_TEXT_LIMIT = 300;
/** One more than the week a reader is shown: their day can be ahead of the server's. */
const AHEAD_DAYS = 8;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * An assistant asks the person it works for. A person asks whoever they name with @,
 * else those who have to do with the item, else everybody else.
 */
export function isAskedOf(
  viewer: { userId: string; displayName: string | null },
  question: Pick<Comment, "authorUserId" | "byAssistant" | "content">,
  item: Pick<WorkItem, "assigneeUserId" | "reporterUserId">,
): boolean {
  const isOwn = question.authorUserId === viewer.userId;
  const text = question.content.toLowerCase();
  const isNamed =
    viewer.displayName !== null && text.includes(`@${viewer.displayName.toLowerCase()}`);
  if (question.byAssistant) return isOwn || isNamed;
  if (isOwn) return false;
  if (isNamed) return true;
  if (/(^|\s)@\p{L}/u.test(text)) return false;
  const concerned = [item.assigneeUserId, item.reporterUserId].filter(
    (id) => id !== null && id !== question.authorUserId,
  );
  return concerned.length === 0 || concerned.includes(viewer.userId);
}

export async function describeWaiting(
  deps: {
    projects: Pick<ProjectRepository, "findAllByWorkspaceId">;
    workItems: Pick<WorkItemRepository, "findByWorkspace">;
    workflows: Pick<WorkflowRepository, "findStatesByWorkflow">;
    adrs: Pick<ArchitectureDecisionRepository, "findByStatus">;
    comments: Pick<CommentRepository, "findOpenQuestions">;
    users: Pick<UserRepository, "findById">;
  },
  { workspaceId, userId, role }: { workspaceId: string; userId: string; role: WorkspaceRole },
): Promise<Waiting> {
  // Someone who can only look cannot do any of it.
  if (!hasMinimumRole(role, "DEVELOPER")) {
    return { questions: [], reviews: [], dated: [], decisions: [] };
  }

  const [projects, items, asked, proposed] = await Promise.all([
    deps.projects.findAllByWorkspaceId(workspaceId),
    deps.workItems.findByWorkspace(workspaceId),
    deps.comments.findOpenQuestions(workspaceId, QUESTIONS_READ),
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

  const openById = new Map(open.map((item) => [item.id, item]));
  const people = await resolvePeople(deps.users, [
    userId,
    ...asked.map(({ authorUserId }) => authorUserId),
    ...[...reviews, ...dated, ...asked.map(({ workItemId }) => openById.get(workItemId))]
      .map((item) => item?.assigneeUserId)
      .filter((id) => typeof id === "string"),
  ]);
  const viewer = { userId, displayName: people.get(userId)?.displayName ?? null };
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
  const questions = asked.flatMap((question): WaitingQuestion[] => {
    const item = openById.get(question.workItemId);
    if (!item || !isAskedOf(viewer, question, item)) return [];
    const { id, content, authorUserId, byAssistant, assistantName, createdAt } = question;
    return [
      {
        id,
        text:
          content.length > QUESTION_TEXT_LIMIT
            ? `${content.slice(0, QUESTION_TEXT_LIMIT).trimEnd()}…`
            : content,
        by: people.get(authorUserId)?.displayName ?? null,
        byAssistant,
        assistantName,
        at: createdAt,
        item: inShort(item),
      },
    ];
  });
  return {
    questions: questions.slice(0, WAITING_LIMIT),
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
