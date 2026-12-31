import { openBlockers } from "../blockers.js";
import { byChosenNext } from "../do-next.js";
import { byDueDate } from "../due-date.js";
import type { ProjectRepository } from "../../projects/project.repository.js";
import type { WorkItemRepository } from "../repositories/work-item.repository.js";
import type { WorkflowRepository } from "../repositories/workflow.repository.js";
import type { WorkItemPriority, WorkItemType } from "../work-management.types.js";

export interface MyWorkItem {
  id: string;
  key: string;
  type: WorkItemType;
  title: string;
  priority: WorkItemPriority;
  dueDate: string | null;
  /** The keys of what it still waits for. */
  blockedBy: string[];
  /** Somebody chose it to be done next. */
  isNext: boolean;
  state: string;
  project: { id: string; name: string };
}

export interface MyWork {
  doing: MyWorkItem[];
  waiting: MyWorkItem[];
}

const MOST_URGENT_FIRST: Record<WorkItemPriority, number> = { URGENT: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };

/**
 * What one person still has to do, in every project of a workspace that is in use.
 * Finished and canceled items are left out, and so are ideas: nobody decided on them.
 */
export async function describeMyWork(
  deps: {
    projects: Pick<ProjectRepository, "findAllByWorkspaceId">;
    workItems: Pick<WorkItemRepository, "findByAssignee" | "findByIds">;
    workflows: Pick<WorkflowRepository, "findStatesByWorkflow">;
  },
  workspaceId: string,
  userId: string,
): Promise<MyWork> {
  const [items, projects] = await Promise.all([
    deps.workItems.findByAssignee(workspaceId, userId),
    deps.projects.findAllByWorkspaceId(workspaceId),
  ]);
  const inUse = new Map(
    projects.filter(({ status }) => status !== "ARCHIVED").map((project) => [project.id, project]),
  );
  const blockers = await deps.workItems.findByIds(workspaceId, [
    ...new Set(items.flatMap(({ blockerIds }) => blockerIds)),
  ]);
  const byId = new Map(blockers.map((blocker) => [blocker.id, blocker]));
  const workflowIds = [...new Set([...items, ...blockers].map(({ workflowId }) => workflowId))];
  const states = new Map(
    (await Promise.all(workflowIds.map((id) => deps.workflows.findStatesByWorkflow(id))))
      .flat()
      .map((state) => [state.id, state]),
  );

  const work: MyWork = { doing: [], waiting: [] };
  const inOrder = [...items].sort(
    (a, b) =>
      byChosenNext(a, b) ||
      MOST_URGENT_FIRST[a.priority] - MOST_URGENT_FIRST[b.priority] ||
      byDueDate(a, b) ||
      Date.parse(a.createdAt) - Date.parse(b.createdAt),
  );
  for (const item of inOrder) {
    const { id, key, type, title, priority, dueDate, ideaSince, projectId, workflowStateId } = item;
    const project = inUse.get(projectId);
    const state = states.get(workflowStateId);
    if (!project || ideaSince || state?.category === "COMPLETED" || state?.category === "CANCELED") {
      continue;
    }
    work[state?.category === "STARTED" ? "doing" : "waiting"].push({
      id,
      key,
      type,
      title,
      priority,
      dueDate,
      blockedBy: openBlockers(item, byId, states).map((blocker) => blocker.key),
      isNext: item.nextSince !== null,
      state: state?.name ?? "",
      project: { id: project.id, name: project.name },
    });
  }
  return work;
}
