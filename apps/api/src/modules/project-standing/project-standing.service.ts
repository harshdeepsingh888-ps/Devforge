import {
  DECISION_LIST_LIMIT,
  type AdrStatus,
  type ArchitectureDecision,
} from "../architecture/architecture.types.js";
import type { ArchitectureDecisionRepository } from "../architecture/repositories/architecture.repository.js";
import type { UserRepository } from "../auth/repositories/user.repository.js";
import type { ProjectRepository } from "../projects/project.repository.js";
import type { Project } from "../projects/project.types.js";
import { openBlockers } from "../work-management/blockers.js";
import { aboutOf, type ProjectAbout } from "../projects/describe-project.js";
import { byChosenNext } from "../work-management/do-next.js";
import { byDueDate } from "../work-management/due-date.js";
import { historyDetails, readHistoryDetails } from "../work-management/history-details.js";
import { resolvePeople, withPeople, type PersonSummary } from "../work-management/work-management.people.js";
import type { WorkspaceRepository } from "../workspaces/workspace.repository.js";
import type { WorkspaceRole } from "../workspaces/workspace.types.js";
import { describeWaiting, type Waiting } from "./waiting.service.js";
import {
  WorkspaceNotFoundError,
  WorkspacePermissionDeniedError,
} from "../workspaces/workspace.errors.js";
import type { CommentRepository } from "../work-management/repositories/comment.repository.js";
import type { WorkItemRepository } from "../work-management/repositories/work-item.repository.js";
import type { WorkflowRepository } from "../work-management/repositories/workflow.repository.js";
import type {
  WorkflowState,
  WorkItem,
  WorkItemHistory,
  WorkItemPriority,
  WorkItemType,
} from "../work-management/work-management.types.js";
import type {
  ActivityCommit,
  ActivityNote,
  ProjectActivity,
  ProjectActivityRepository,
  TimelineWindow,
} from "./project-activity.js";
import type { ProjectNote, ProjectNoteRepository } from "./project-note.repository.js";

export interface StandingItem {
  id: string;
  key: string;
  type: WorkItemType;
  title: string;
  priority: WorkItemPriority;
  /** A day such as 2027-01-31. */
  dueDate: string | null;
  /** The keys of what it still waits for. */
  blockedBy: string[];
  /** Somebody chose it to be done next, so it is listed before the others. */
  isNext: boolean;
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
  /** Written by an assistant in that person's name. */
  byAssistant: boolean;
  /** What that assistant calls itself, when it said so. */
  assistantName: string | null;
  at: string;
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

/** A change as history keeps it, with names for the ids. */
export interface StandingChange
  extends Pick<
    WorkItemHistory,
    "action" | "actorUserId" | "fromAssigneeUserId" | "toAssigneeUserId" | "metadataJson"
  > {
  actor: PersonSummary | null;
  fromAssignee: PersonSummary | null;
  toAssignee: PersonSummary | null;
  fromState: string | null;
  toState: string | null;
}

export type RecentEntry = { at: string; items: { id: string; key: string; title: string }[] } & (
  | { kind: "note"; note: StandingNote }
  | { kind: "project-note"; note: StandingNote }
  | { kind: "commit"; commit: StandingCommit }
  /** Changes made in one go are told as one; only created items can be several. */
  | { kind: "change"; change: StandingChange }
  /** Only its state of today: when it was proposed, or last changed after that. */
  | { kind: "decision"; decision: StandingDecision }
);

export interface StandingDecision {
  id: string;
  title: string;
  status: AdrStatus;
  decision: string;
  /** False when it holds for the whole workspace. */
  isOfProject: boolean;
}

export interface FinishedItem extends StandingItem {
  at: string;
}

/** Where a project stands, from what is stored and nothing else. */
export interface ProjectStanding {
  /** What the project is, how it is started, where it runs. Empty until somebody writes it. */
  about: ProjectAbout;
  /** Items with nothing below them. A group is as done as what is in it. */
  counts: { done: number; doing: number; waiting: number; total: number };
  lastActivityAt: string | null;
  /** The last thing someone wrote about where the project was left. */
  note: (StandingNote & { isOutdated: boolean }) | null;
  /**
   * The one worked on last comes first: that is where the work stopped. Those
   * nobody left a trace on come after the others.
   */
  doing: OpenWork[];
  /** Most urgent first, and of those equally urgent the one due first. */
  next: StandingItem[];
  /** Finished within about a month, newest first. */
  finished: FinishedItem[];
  /**
   * How many were written down within that month as done already. They are not among
   * `finished`: nobody knows when that was.
   */
  writtenDownDone: number;
  /**
   * Commits in the project's repositories that name no item, newest first, from after the
   * note above when there is one. `count` also counts those left out.
   */
  looseCommits: {
    commits: StandingCommit[];
    count: number;
    /** No repository belongs to the project, and one in the workspace to none. */
    mayMiss: boolean;
  };
  /** Newest first. `ideaCount` also counts those left out. */
  ideas: StandingIdea[];
  ideaCount: number;
  /** Newest first, without the note above. */
  recent: RecentEntry[];
  hasMoreRecent: boolean;
  groups: { key: string; title: string; done: number; total: number }[];
  /** Newest first. Rejected ones too, so that nobody proposes them again. */
  decisions: StandingDecision[];
}

/** One project among the others, for somebody who does not know which to open. */
export interface ProjectGlance {
  id: string;
  key: string;
  name: string;
  counts: ProjectStanding["counts"];
  lastActivityAt: string | null;
  /** The beginning of the note on where it was left. */
  note: ProjectStanding["note"];
  /** The first of `doing` that somebody left a trace on: where the work stopped. */
  stoppedAt: { id: string; key: string; title: string } | null;
}

export interface WorkspaceOverview {
  /** The one worked on last comes first. Archived ones are left out. */
  projects: ProjectGlance[];
  /** Also counts those left out because there are too many. */
  projectCount: number;
}

/** Every project takes a few queries of its own. */
export const OVERVIEW_LIMIT = 50;
const OVERVIEW_AT_ONCE = 5;
const GLANCE_NOTE_LIMIT = 400;

export const STANDING_LIMITS = { doing: 25, next: 10, finished: 100, looseCommits: 10, ideas: 20, recent: 15, groups: 20, decisions: 20 };
/** How far back somebody can look in one go. */
export const CHANGES_LIMIT = 200;
/** Thirty days, and one more because a day begins earlier in the east. */
const FINISHED_MS = 31 * 24 * 60 * 60 * 1000;
/** Made in the state Done. Whoever makes an item and then moves it there takes longer. */
const WRITTEN_DOWN_MS = 1000;
const MIN_READ = 100;
/** Changes at most this long after each other were made in one go. */
const ONE_GO_MS = 10 * 60 * 1000;
const TEXT_LIMIT = 1_000;
export const PROJECT_NOTE_LIMIT = 5_000;

const MOST_URGENT_FIRST: Record<WorkItemPriority, number> = {
  URGENT: 0,
  HIGH: 1,
  MEDIUM: 2,
  LOW: 3,
};

const shorten = (text: string, limit = TEXT_LIMIT): string =>
  text.length > limit ? `${text.slice(0, limit).trimEnd()}…` : text;
const byNewest = (a: string, b: string): number => Date.parse(b) - Date.parse(a);
const newest = (times: (string | null | undefined)[]): string | null =>
  times.filter((time) => typeof time === "string").sort(byNewest)[0] ?? null;

/** What is work, what is an idea, and how far the work is. */
export function sortOut(items: readonly WorkItem[], states: ReadonlyMap<string, WorkflowState>) {
  const categoryOf = (item: WorkItem) => states.get(item.workflowStateId)?.category;
  const decidedOn = items.filter(({ ideaSince }) => ideaSince === null);
  const groupIds = new Set(decidedOn.map(({ parentId }) => parentId));
  const work = decidedOn.filter(({ id }) => !groupIds.has(id));
  const done = work.filter((item) => categoryOf(item) === "COMPLETED");
  const doing = work.filter((item) => categoryOf(item) === "STARTED");
  const waiting = work.filter((item) =>
    ["BACKLOG", "UNSTARTED"].includes(categoryOf(item) ?? ""),
  );
  const counts = {
    done: done.length,
    doing: doing.length,
    waiting: waiting.length,
    total: done.length + doing.length + waiting.length,
  };
  return { groupIds, done, doing, waiting, counts };
}

/** What was finished lately, the newest first. */
function finishedLately(done: readonly WorkItem[]) {
  const since = Date.now() - FINISHED_MS;
  const lately = done.filter(
    (item): item is WorkItem & { completedAt: string } =>
      Date.parse(item.completedAt ?? "") >= since,
  );
  const finished = lately.filter(
    ({ completedAt, createdAt }) =>
      Date.parse(completedAt) - Date.parse(createdAt) >= WRITTEN_DOWN_MS,
  );
  return {
    finished: finished
      .sort((a, b) => byNewest(a.completedAt, b.completedAt))
      .slice(0, STANDING_LIMITS.finished),
    writtenDownDone: lately.length - finished.length,
  };
}

/** What was left behind on the open items, the one worked on last first. */
function traceWork(doing: readonly WorkItem[], found: ProjectActivity) {
  return doing
    .map((item) => {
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
      const editedAt = edited && (!since || Date.parse(edited) > Date.parse(since)) ? edited : null;

      return {
        item,
        since,
        note,
        commit,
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
}

/** When something was last done to the project, and whether that was after its note. */
function dateWork(
  found: ProjectActivity,
  items: readonly WorkItem[],
  decisions: readonly ArchitectureDecision[],
  note: ProjectNote | undefined,
) {
  const lastWorkAt = newest([
    found.lastChangeAt,
    found.lastCommitAt,
    ...items.map(({ updatedAt }) => updatedAt),
    ...decisions.filter(({ projectId }) => projectId).map(({ updatedAt }) => updatedAt),
  ]);
  return {
    lastActivityAt: newest([lastWorkAt, note?.createdAt]),
    isNoteOutdated:
      note !== undefined &&
      lastWorkAt !== null &&
      Date.parse(lastWorkAt) > Date.parse(note.createdAt),
  };
}

const toProjectNote = (
  note: ProjectNote,
  people: ReadonlyMap<string, PersonSummary>,
): StandingNote => ({
  // Whole: it is short of its limit already, and its end says what comes next.
  text: note.content,
  by: people.get(note.authorUserId)?.displayName ?? null,
  byAssistant: note.byAssistant,
  assistantName: note.assistantName,
  at: note.createdAt,
});

export class ProjectStandingService {
  constructor(
    private readonly deps: {
      projects: ProjectRepository;
      workItems: WorkItemRepository;
      workflows: WorkflowRepository;
      adrs: ArchitectureDecisionRepository;
      comments: Pick<CommentRepository, "findOpenQuestions">;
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
    assistantName?: string | null;
  }): Promise<boolean> {
    const { workspaceId, projectId, actorUserId, content } = note;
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
      byAssistant: note.byAssistant ?? false,
      assistantName: note.assistantName ?? null,
    });
    return true;
  }

  /** Every project in short. Says the same as `describe` does about each. */
  async describeAll(workspaceId: string): Promise<WorkspaceOverview> {
    const [allProjects, allItems, decisions] = await Promise.all([
      this.deps.projects.findAllByWorkspaceId(workspaceId),
      this.deps.workItems.findByWorkspace(workspaceId),
      this.deps.adrs.findByWorkspace(workspaceId, undefined, DECISION_LIST_LIMIT),
    ]);
    const states = await this.statesOf(allItems);
    const itemsOf = new Map<string, WorkItem[]>();
    for (const item of allItems) {
      itemsOf.set(item.projectId, [...(itemsOf.get(item.projectId) ?? []), item]);
    }

    const open = allProjects
      .filter(({ status }) => status !== "ARCHIVED")
      .map((project) => {
        const items = itemsOf.get(project.id) ?? [];
        const touchedAt = newest([project.createdAt, ...items.map(({ updatedAt }) => updatedAt)])!;
        return { project, items, touchedAt };
      })
      .sort((a, b) => byNewest(a.touchedAt, b.touchedAt));

    const glances: ProjectGlance[] = [];
    const looked = open.slice(0, OVERVIEW_LIMIT);
    // A few at a time, so that one page does not take every database connection.
    for (let start = 0; start < looked.length; start += OVERVIEW_AT_ONCE) {
      glances.push(
        ...(await Promise.all(
          looked
            .slice(start, start + OVERVIEW_AT_ONCE)
            .map(({ project, items }) => this.glanceAt(project, items, states, decisions)),
        )),
      );
    }
    return {
      projects: glances.sort(
        (a, b) =>
          Number(a.lastActivityAt === null) - Number(b.lastActivityAt === null) ||
          byNewest(a.lastActivityAt ?? "", b.lastActivityAt ?? "") ||
          a.name.localeCompare(b.name),
      ),
      projectCount: open.length,
    };
  }

  private async glanceAt(
    { id, workspaceId, key, name }: Project,
    items: readonly WorkItem[],
    states: ReadonlyMap<string, WorkflowState>,
    decisions: readonly ArchitectureDecision[],
  ): Promise<ProjectGlance> {
    const { doing, counts } = sortOut(items, states);
    const [found, [note]] = await Promise.all([
      this.deps.activity.read(
        workspaceId,
        id,
        doing.map((item) => item.id),
      ),
      this.deps.notes.findRecent(workspaceId, id, 1),
    ]);
    const people = await resolvePeople(this.deps.users, note ? [note.authorUserId] : []);
    const { lastActivityAt, isNoteOutdated } = dateWork(
      found,
      items,
      decisions.filter(({ projectId }) => projectId === id),
      note,
    );
    const stopped = traceWork(doing, found).find(({ hasNoTrace }) => !hasNoTrace)?.item;

    return {
      id,
      key,
      name,
      counts,
      lastActivityAt,
      note: note
        ? {
            ...toProjectNote(note, people),
            text: shorten(note.content, GLANCE_NOTE_LIMIT),
            isOutdated: isNoteOutdated,
          }
        : null,
      stoppedAt: stopped ? { id: stopped.id, key: stopped.key, title: stopped.title } : null,
    };
  }

  /** What stands still until this person does something. */
  describeWaiting(viewer: {
    workspaceId: string;
    userId: string;
    role: WorkspaceRole;
  }): Promise<Waiting> {
    return describeWaiting(this.deps, viewer);
  }

  /** Null when the workspace has no such project. */
  async describe(
    workspaceId: string,
    projectId: string,
    window: TimelineWindow = { limit: STANDING_LIMITS.recent },
  ): Promise<ProjectStanding | null> {
    const { projects, workItems, adrs, activity } = this.deps;
    const project = await projects.findById(workspaceId, projectId);
    if (!project) return null;

    const [items, allDecisions, projectNotes] = await Promise.all([
      workItems.findByWorkspace(workspaceId, projectId),
      adrs.findByWorkspace(workspaceId, undefined, DECISION_LIST_LIMIT),
      this.deps.notes.findRecent(workspaceId, projectId, 1),
    ]);
    const decisions = allDecisions.filter(
      (decision) => decision.projectId === null || decision.projectId === projectId,
    );
    const states = await this.statesOf(items);
    const byId = new Map(items.map((item) => [item.id, item]));
    const ideas = items
      .filter((item) => item.ideaSince !== null)
      .sort((a, b) => byNewest(a.ideaSince!, b.ideaSince!));
    const { groupIds, done, doing, waiting, counts } = sortOut(items, states);
    waiting.sort(
      (a, b) =>
        byChosenNext(a, b) ||
        MOST_URGENT_FIRST[a.priority] - MOST_URGENT_FIRST[b.priority] ||
        byDueDate(a, b) ||
        a.number - b.number,
    );

    const [note] = projectNotes;
    const [found, timeline, loose] = await Promise.all([
      activity.read(
        workspaceId,
        projectId,
        doing.map(({ id }) => id),
      ),
      this.timelineOf(workspaceId, projectId, { items, states, decisions }, window),
      activity.readLooseCommits(workspaceId, projectId, {
        limit: STANDING_LIMITS.looseCommits,
        ...(note && { since: new Date(note.createdAt) }),
      }),
    ]);
    const people = await resolvePeople(this.deps.users, [
      ...items.map(({ assigneeUserId }) => assigneeUserId).filter((id) => id !== null),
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
        dueDate: item.dueDate,
        blockedBy: openBlockers(item, byId, states).map(({ key }) => key),
        isNext: item.nextSince !== null,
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
      byAssistant: note.byAssistant,
      assistantName: note.assistantName,
      at: note.createdAt,
    });

    const openWork = traceWork(doing, found).map(
      ({ item, note, commit, ...rest }): OpenWork => ({
        ...toItem(item),
        ...rest,
        lastNote: note ? toNote(note) : null,
        lastCommit: commit ? toCommit(commit) : null,
      }),
    );
    const { finished, writtenDownDone } = finishedLately(done);
    const { lastActivityAt, isNoteOutdated } = dateWork(found, items, decisions, note);

    return {
      about: aboutOf(project),
      counts,
      lastActivityAt,
      note: note ? { ...toProjectNote(note, people), isOutdated: isNoteOutdated } : null,
      doing: openWork.slice(0, STANDING_LIMITS.doing),
      next: waiting.slice(0, STANDING_LIMITS.next).map(toItem),
      finished: finished.map((item) => ({ ...toItem(item), at: item.completedAt })),
      writtenDownDone,
      looseCommits: { ...loose, commits: loose.commits.map(toCommit) },
      ideas: ideas.slice(0, STANDING_LIMITS.ideas).map((item) => ({
        ...toItem(item),
        description: item.description && shorten(item.description),
        since: item.ideaSince!,
      })),
      ideaCount: ideas.length,
      recent: timeline.entries,
      hasMoreRecent: timeline.hasMore,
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

  /** What happened, further back than `describe` tells. Null when there is no such project. */
  async listChanges(
    workspaceId: string,
    projectId: string,
    window: TimelineWindow,
  ): Promise<{ entries: RecentEntry[]; hasMore: boolean } | null> {
    if (!(await this.deps.projects.findById(workspaceId, projectId))) return null;
    const [items, decisions] = await Promise.all([
      this.deps.workItems.findByWorkspace(workspaceId, projectId),
      this.deps.adrs.findByWorkspace(workspaceId, undefined, DECISION_LIST_LIMIT),
    ]);
    const known = {
      items,
      states: await this.statesOf(items),
      decisions: decisions.filter(({ projectId: of }) => of === null || of === projectId),
    };
    return this.timelineOf(workspaceId, projectId, known, window);
  }

  private async timelineOf(
    workspaceId: string,
    projectId: string,
    known: {
      items: readonly WorkItem[];
      states: ReadonlyMap<string, WorkflowState>;
      decisions: readonly ArchitectureDecision[];
    },
    { limit, since }: TimelineWindow,
  ): Promise<{ entries: RecentEntry[]; hasMore: boolean }> {
    // More than wanted, because changes made in one go become one entry. And one more
    // of each kind, to know whether there are others.
    const enough = Math.max(limit, MIN_READ);
    const window = { limit: enough + 1, ...(since && { since }) };
    const [{ notes, commits, changes }, projectNotes] = await Promise.all([
      this.deps.activity.readTimeline(workspaceId, projectId, window),
      this.deps.notes.findRecent(workspaceId, projectId, enough + 2),
    ]);
    const [people, named] = await Promise.all([
      resolvePeople(
        this.deps.users,
        [...notes, ...projectNotes].map(({ authorUserId }) => authorUserId),
      ),
      withPeople(this.deps.users, changes),
    ]);
    const nameOf = (userId: string): string | null => people.get(userId)?.displayName ?? null;
    const byId = new Map(known.items.map((item) => [item.id, item]));
    const refsTo = (ids: readonly string[]): RecentEntry["items"] =>
      ids
        .map((id) => byId.get(id))
        .filter((item) => item !== undefined)
        .map(({ id, key, title }) => ({ id, key, title }));
    const stateName = (id: string | null): string | null =>
      (id && known.states.get(id)?.name) || null;
    const toNote = ({
      content,
      authorUserId,
      byAssistant,
      assistantName,
      createdAt,
    }: Omit<ActivityNote, "workItemId">): StandingNote => ({
      text: shorten(content),
      by: nameOf(authorUserId),
      byAssistant,
      assistantName,
      at: createdAt,
    });

    const all: RecentEntry[] = [
      ...notes.map((note) => ({
        kind: "note" as const,
        at: note.createdAt,
        items: refsTo([note.workItemId]),
        note: toNote(note),
      })),
      // The newest one is given on its own.
      ...projectNotes.slice(1).map((note) => ({
        kind: "project-note" as const,
        at: note.createdAt,
        items: [],
        note: toNote(note),
      })),
      ...commits.map((commit) => ({
        kind: "commit" as const,
        at: commit.committedAt,
        items: refsTo(commit.workItemIds),
        commit: toCommit(commit),
      })),
      ...named.map((change) => ({
        kind: "change" as const,
        at: change.createdAt,
        items: refsTo([change.workItemId]),
        change: {
          action: change.action,
          actorUserId: change.actorUserId,
          actor: change.actor,
          fromAssigneeUserId: change.fromAssigneeUserId,
          fromAssignee: change.fromAssignee,
          toAssigneeUserId: change.toAssigneeUserId,
          toAssignee: change.toAssignee,
          fromState: stateName(change.fromStateId),
          toState: stateName(change.toStateId),
          metadataJson: withoutOldTexts(change.metadataJson),
        },
      })),
      ...known.decisions.map((decision) => ({
        kind: "decision" as const,
        at: decision.status === "PROPOSED" ? decision.createdAt : decision.updatedAt,
        items: [],
        decision: toDecision(decision),
      })),
    ]
      .filter(({ at }) => !since || Date.parse(at) >= since.getTime())
      .sort((a, b) => byNewest(a.at, b.at));

    const entries = doneInOneGo(all.slice(0, enough));
    return {
      entries: entries.slice(0, limit),
      hasMore: entries.length > limit || all.length > enough,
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

/** The description somebody replaced can be long, and only the item's own history shows it. */
function withoutOldTexts(metadataJson: string | null): string | null {
  const { changes } = readHistoryDetails(metadataJson);
  if (!metadataJson || !changes.some(({ field }) => field === "description")) return metadataJson;
  return JSON.stringify({
    ...(JSON.parse(metadataJson) as object),
    changes: changes.map((change) =>
      change.field === "description" ? { ...change, from: change.from && "…" } : change,
    ),
  });
}

type ChangeEntry = Extract<RecentEntry, { kind: "change" }>;

/**
 * Two changes, one right after the other, told as one. Null when they are two things.
 * Twenty items written down in a row are one plan; an item that went from Backlog over In
 * Progress to Done was finished; four fields filled in one by one are one edit, and so are
 * the boxes of a checklist, ticked one by one in the description.
 */
function joinChanges(older: ChangeEntry, newer: ChangeEntry): ChangeEntry | null {
  const [from, to] = [older.change, newer.change];
  if (from.action !== to.action || from.actorUserId !== to.actorUserId) return null;

  if (to.action === "CREATED") {
    // Both through an assistant or both by hand, both ideas or both work.
    if (from.metadataJson !== to.metadataJson) return null;
    return { ...newer, items: [...older.items, ...newer.items] };
  }
  if (older.items[0]?.id !== newer.items[0]?.id) return null;

  if (to.action === "TRANSITIONED") {
    const isBack = from.fromState === to.toState;
    if (isBack || from.metadataJson !== to.metadataJson) return null;
    return { ...newer, change: { ...to, fromState: from.fromState } };
  }

  const [before, after] = [from, to].map(({ metadataJson }) => readHistoryDetails(metadataJson));
  const last = after!.changes.find((change) => change.field === "description");
  const changes = before!.changes.map((change) =>
    last && change.field === "description" ? { ...change, isEmptyNow: last.isEmptyNow } : change,
  );
  const isTold = changes.some(({ field }) => field === "description");
  changes.push(...after!.changes.filter((change) => !isTold || change !== last));
  const fields = changes.map(({ field }) => field);
  if (
    before!.isByAssistant !== after!.isByAssistant ||
    before!.assistantName !== after!.assistantName ||
    before!.changes.length === 0 ||
    after!.changes.length === 0 ||
    new Set(fields).size !== fields.length
  ) {
    return null;
  }
  const assigned = before!.changes.some(({ field }) => field === "assignee") ? from : to;
  return {
    ...newer,
    change: {
      ...to,
      fromAssigneeUserId: assigned.fromAssigneeUserId,
      fromAssignee: assigned.fromAssignee,
      toAssigneeUserId: assigned.toAssigneeUserId,
      toAssignee: assigned.toAssignee,
      metadataJson: historyDetails(
        after!.assistantName
          ? { assistant: after!.assistantName }
          : after!.isByAssistant
            ? "assistant"
            : undefined,
        changes,
      ),
    },
  };
}

function doneInOneGo(entries: readonly RecentEntry[]): RecentEntry[] {
  const joined: RecentEntry[] = [];
  let oldest = 0;
  for (const entry of entries) {
    const at = Date.parse(entry.at);
    const newer = joined.at(-1);
    const both =
      newer?.kind === "change" && entry.kind === "change" && oldest - at <= ONE_GO_MS
        ? joinChanges(entry, newer)
        : null;
    if (both) joined[joined.length - 1] = both;
    else joined.push(entry);
    oldest = at;
  }
  return joined;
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
