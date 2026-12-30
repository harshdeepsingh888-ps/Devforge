import {
  DECISION_LIST_LIMIT,
  type AdrStatus,
  type ArchitectureDecision,
} from "../architecture/architecture.types.js";
import type { ArchitectureDecisionRepository } from "../architecture/repositories/architecture.repository.js";
import type { UserRepository } from "../auth/repositories/user.repository.js";
import type { ProjectRepository } from "../projects/project.repository.js";
import { resolvePeople } from "../work-management/work-management.people.js";
import type { WorkspaceRepository } from "../workspaces/workspace.repository.js";
import {
  WorkspaceNotFoundError,
  WorkspacePermissionDeniedError,
} from "../workspaces/workspace.errors.js";
import type { WorkItemRepository } from "../work-management/repositories/work-item.repository.js";
import type { WorkflowRepository } from "../work-management/repositories/workflow.repository.js";
import type {
  WorkflowState,
  WorkItem,
  WorkItemPriority,
  WorkItemType,
} from "../work-management/work-management.types.js";
import type {
  ActivityCommit,
  ActivityNote,
  ProjectActivityRepository,
} from "./project-activity.js";
import type { ProjectNote, ProjectNoteRepository } from "./project-note.repository.js";

export interface StandingItem {
  id: string;
  key: string;
  type: WorkItemType;
  title: string;
  priority: WorkItemPriority;
  /** The name of the state it is in, such as "In Progress". */
  state: string;
  assignee: string | null;
  /** What it is a part of, such as "CR-1 Payments". */
  partOf: string | null;
}

/** Not decided on, so it counts nowhere. */
export interface StandingIdea extends StandingItem {
  description: string | null;
  since: string;
}

export interface StandingNote {
  text: string;
  /** Null when the person can no longer be found. */
  by: string | null;
  at: string;
}

/** About the project as a whole, not about one item. */
export interface ProjectStandingNote extends StandingNote {
  byAssistant: boolean;
}

export interface StandingCommit {
  sha: string;
  message: string;
  by: string;
  at: string;
  url: string;
}

export interface OpenWork extends StandingItem {
  /** When it got into this state. Null when nothing recorded it. */
  since: string | null;
  lastNote: StandingNote | null;
  lastCommit: StandingCommit | null;
  /** When its details were last edited after it got into this state. */
  editedAt: string | null;
  /** The newest of the above. */
  lastActivityAt: string;
  /**
   * No note and no commit at all, and no edit since it got into this state. A note
   * from before counts: moving an item on to review does not make it silent.
   */
  hasNoTrace: boolean;
}

export type RecentEntry = { at: string; items: { id: string; key: string; title: string }[] } & (
  | { kind: "note"; note: StandingNote }
  | { kind: "project-note"; note: ProjectStandingNote }
  | { kind: "commit"; commit: StandingCommit }
  | { kind: "finished" }
);

export interface StandingDecision {
  id: string;
  title: string;
  status: AdrStatus;
  decision: string;
  /** False when it holds for the whole workspace. */
  isOfProject: boolean;
}

/** Where a project stands, from what is stored and nothing else. */
export interface ProjectStanding {
  /** Items with nothing below them. A group is as done as what is in it. */
  counts: { done: number; doing: number; waiting: number; total: number };
  lastActivityAt: string | null;
  /** The last thing someone wrote about where the project was left. */
  note: (ProjectStandingNote & { isOutdated: boolean }) | null;
  /**
   * The one worked on last comes first: that is where the work stopped. Those
   * nobody left a trace on come after the others.
   */
  doing: OpenWork[];
  /** Most urgent first. */
  next: StandingItem[];
  /** Newest first. `ideaCount` also counts those left out. */
  ideas: StandingIdea[];
  ideaCount: number;
  /** Newest first. */
  recent: RecentEntry[];
  groups: { key: string; title: string; done: number; total: number }[];
  /** Newest first. Rejected ones too, so that nobody proposes them again. */
  decisions: StandingDecision[];
}

export const STANDING_LIMITS = { doing: 25, next: 10, ideas: 20, recent: 10, groups: 20, decisions: 20, projectNotes: 3 };
const TEXT_LIMIT = 1_000;
export const PROJECT_NOTE_LIMIT = 5_000;

const MOST_URGENT_FIRST: Record<WorkItemPriority, number> = {
  URGENT: 0,
  HIGH: 1,
  MEDIUM: 2,
  LOW: 3,
};

const shorten = (text: string): string =>
  text.length > TEXT_LIMIT ? `${text.slice(0, TEXT_LIMIT).trimEnd()}…` : text;
const byNewest = (a: string, b: string): number => Date.parse(b) - Date.parse(a);
const newest = (times: (string | null | undefined)[]): string | null =>
  times.filter((time) => typeof time === "string").sort(byNewest)[0] ?? null;

export class ProjectStandingService {
  constructor(
    private readonly deps: {
      projects: ProjectRepository;
      workItems: WorkItemRepository;
      workflows: WorkflowRepository;
      adrs: ArchitectureDecisionRepository;
      users: Pick<UserRepository, "findById">;
      activity: ProjectActivityRepository;
      notes: ProjectNoteRepository;
      workspaces: Pick<WorkspaceRepository, "findMembership">;
    },
  ) {}

  /** False when the workspace has no such project. */
  async leaveNote(note: {
    workspaceId: string;
    projectId: string;
    actorUserId: string;
    content: string;
    byAssistant?: boolean;
  }): Promise<boolean> {
    const { workspaceId, projectId, actorUserId, content, byAssistant = false } = note;
    const membership = await this.deps.workspaces.findMembership(workspaceId, actorUserId);
    if (!membership) throw new WorkspaceNotFoundError();
    if (membership.role === "VIEWER") {
      throw new WorkspacePermissionDeniedError("Action requires DEVELOPER or higher role.");
    }
    if (!(await this.deps.projects.findById(workspaceId, projectId))) return false;

    await this.deps.notes.add({
      workspaceId,
      projectId,
      authorUserId: actorUserId,
      content: content.trim(),
      byAssistant,
    });
    return true;
  }

  /** Null when the workspace has no such project. */
  async describe(workspaceId: string, projectId: string): Promise<ProjectStanding | null> {
    const { projects, workItems, adrs, activity } = this.deps;
    const project = await projects.findById(workspaceId, projectId);
    if (!project) return null;

    const [items, allDecisions, projectNotes] = await Promise.all([
      workItems.findByWorkspace(workspaceId, projectId),
      adrs.findByWorkspace(workspaceId, undefined, DECISION_LIST_LIMIT),
      this.deps.notes.findRecent(workspaceId, projectId, STANDING_LIMITS.projectNotes),
    ]);
    const decisions = allDecisions.filter(
      (decision) => decision.projectId === null || decision.projectId === projectId,
    );
    const states = await this.statesOf(items);
    const categoryOf = (item: WorkItem) => states.get(item.workflowStateId)?.category;

    const byId = new Map(items.map((item) => [item.id, item]));
    const ideas = items
      .filter((item) => item.ideaSince !== null)
      .sort((a, b) => byNewest(a.ideaSince!, b.ideaSince!));
    const decidedOn = items.filter(({ ideaSince }) => ideaSince === null);
    const groupIds = new Set(decidedOn.map(({ parentId }) => parentId));
    const work = decidedOn.filter(({ id }) => !groupIds.has(id));
    const done = work.filter((item) => categoryOf(item) === "COMPLETED");
    const doing = work.filter((item) => categoryOf(item) === "STARTED");
    const waiting = work
      .filter((item) => ["BACKLOG", "UNSTARTED"].includes(categoryOf(item) ?? ""))
      .sort(
        (a, b) =>
          MOST_URGENT_FIRST[a.priority] - MOST_URGENT_FIRST[b.priority] || a.number - b.number,
      );

    const found = await activity.read(
      workspaceId,
      projectId,
      doing.map(({ id }) => id),
    );
    const people = await resolvePeople(this.deps.users, [
      ...items.map(({ assigneeUserId }) => assigneeUserId).filter((id) => id !== null),
      ...found.recentNotes.map(({ authorUserId }) => authorUserId),
      ...found.lastNotes.map(({ authorUserId }) => authorUserId),
      ...projectNotes.map(({ authorUserId }) => authorUserId),
    ]);

    const toItem = (item: WorkItem): StandingItem => {
      const parent = item.parentId ? byId.get(item.parentId) : undefined;
      return {
        id: item.id,
        key: item.key,
        type: item.type,
        title: item.title,
        priority: item.priority,
        state: states.get(item.workflowStateId)?.name ?? "",
        assignee: item.assigneeUserId
          ? (people.get(item.assigneeUserId)?.displayName ?? null)
          : null,
        partOf: parent ? `${parent.key} ${parent.title}` : null,
      };
    };
    const toNote = (note: ActivityNote): StandingNote => ({
      text: shorten(note.content),
      by: people.get(note.authorUserId)?.displayName ?? null,
      at: note.createdAt,
    });
    const toProjectNote = (note: ProjectNote): ProjectStandingNote => ({
      // Whole: it is short of its limit already, and its end says what comes next.
      text: note.content,
      by: people.get(note.authorUserId)?.displayName ?? null,
      at: note.createdAt,
      byAssistant: note.byAssistant,
    });
    const refsTo = (ids: readonly string[]) =>
      ids
        .map((id) => byId.get(id))
        .filter((item) => item !== undefined)
        .map(({ id, key, title }) => ({ id, key, title }));

    const openWork = doing
      .map((item): OpenWork => {
        const changedAt = (...actions: string[]) =>
          newest(
            found.lastChanges
              .filter(({ workItemId, action }) => workItemId === item.id && actions.includes(action))
              .map(({ createdAt }) => createdAt),
          );
        const note = found.lastNotes.find(({ workItemId }) => workItemId === item.id);
        const commit = found.lastCommits.find(({ workItemId }) => workItemId === item.id)?.commit;
        const since = changedAt("TRANSITIONED") ?? changedAt("CREATED");
        const edited = changedAt("UPDATED", "ASSIGNED");
        const editedAt =
          edited && (!since || Date.parse(edited) > Date.parse(since)) ? edited : null;

        return {
          ...toItem(item),
          since,
          lastNote: note ? toNote(note) : null,
          lastCommit: commit ? toCommit(commit) : null,
          editedAt,
          lastActivityAt:
            newest([since, note?.createdAt, commit?.committedAt, editedAt]) ?? item.createdAt,
          hasNoTrace: !note && !commit && !editedAt,
        };
      })
      .sort(
        (a, b) =>
          Number(a.hasNoTrace) - Number(b.hasNoTrace) ||
          byNewest(a.lastActivityAt, b.lastActivityAt),
      );

    const recent: RecentEntry[] = [
      ...found.recentNotes.map((note) => ({
        kind: "note" as const,
        at: note.createdAt,
        items: refsTo([note.workItemId]),
        note: toNote(note),
      })),
      // The newest one is given on its own. Of the older ones only a few: each names a
      // next step that has probably been taken.
      ...projectNotes.slice(1).map((note) => ({
        kind: "project-note" as const,
        at: note.createdAt,
        items: [],
        note: { ...toProjectNote(note), text: shorten(note.content) },
      })),
      ...found.recentCommits.map((commit) => ({
        kind: "commit" as const,
        at: commit.committedAt,
        items: refsTo(commit.workItemIds),
        commit: toCommit(commit),
      })),
      ...items
        .filter((item) => item.completedAt && categoryOf(item) === "COMPLETED")
        .map((item) => ({ kind: "finished" as const, at: item.completedAt!, items: refsTo([item.id]) })),
    ].sort((a, b) => byNewest(a.at, b.at));

    const lastWorkAt = newest([
      found.lastChangeAt,
      found.recentCommits[0]?.committedAt,
      ...items.map(({ updatedAt }) => updatedAt),
      ...decisions.filter(({ projectId: of }) => of).map(({ updatedAt }) => updatedAt),
    ]);
    const [note] = projectNotes;

    return {
      counts: {
        done: done.length,
        doing: doing.length,
        waiting: waiting.length,
        total: done.length + doing.length + waiting.length,
      },
      lastActivityAt: newest([lastWorkAt, note?.createdAt]),
      note: note
        ? {
            ...toProjectNote(note),
            isOutdated: lastWorkAt !== null && Date.parse(lastWorkAt) > Date.parse(note.createdAt),
          }
        : null,
      doing: openWork.slice(0, STANDING_LIMITS.doing),
      next: waiting.slice(0, STANDING_LIMITS.next).map(toItem),
      ideas: ideas.slice(0, STANDING_LIMITS.ideas).map((item) => ({
        ...toItem(item),
        description: item.description && shorten(item.description),
        since: item.ideaSince!,
      })),
      ideaCount: ideas.length,
      recent: recent.slice(0, STANDING_LIMITS.recent),
      groups: items
        .filter(({ type, id }) => type === "EPIC" && groupIds.has(id))
        .slice(0, STANDING_LIMITS.groups)
        .map((epic) => {
          const isInside = (item: WorkItem): boolean =>
            item.parentId === epic.id ||
            (item.parentId !== null && byId.get(item.parentId)?.parentId === epic.id);
          const inside = [...done, ...doing, ...waiting].filter(isInside);
          return {
            key: epic.key,
            title: epic.title,
            done: inside.filter((item) => done.includes(item)).length,
            total: inside.length,
          };
        }),
      decisions: decisions
        .filter(({ status }) => status !== "DEPRECATED")
        .slice(0, STANDING_LIMITS.decisions)
        .map(toDecision),
    };
  }

  private async statesOf(items: readonly WorkItem[]): Promise<Map<string, WorkflowState>> {
    const workflowIds = [...new Set(items.map(({ workflowId }) => workflowId))];
    const states = await Promise.all(
      workflowIds.map((id) => this.deps.workflows.findStatesByWorkflow(id)),
    );
    return new Map(states.flat().map((state) => [state.id, state]));
  }
}

function toCommit(commit: ActivityCommit): StandingCommit {
  return {
    sha: commit.sha,
    message: shorten(commit.message),
    by: commit.authorName,
    at: commit.committedAt,
    url: commit.url,
  };
}

function toDecision(decision: ArchitectureDecision): StandingDecision {
  return {
    id: decision.id,
    title: decision.title,
    status: decision.status,
    decision: shorten(decision.decision),
    isOfProject: decision.projectId !== null,
  };
}
