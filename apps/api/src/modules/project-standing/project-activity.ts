import type { WorkItemHistory } from "../work-management/work-management.types.js";

export interface ActivityNote {
  workItemId: string;
  authorUserId: string;
  content: string;
  byAssistant: boolean;
  assistantName: string | null;
  createdAt: string;
}

/** No email address: everyone in the workspace can read it. */
export interface ActivityCommit {
  id: string;
  sha: string;
  message: string;
  authorName: string;
  committedAt: string;
  url: string;
  /** The project's items it names. */
  workItemIds: string[];
}

export type ActivityChange = Pick<WorkItemHistory, "workItemId" | "action" | "createdAt">;

/** What happened, newest first, up to the limit of each kind. */
export interface ProjectTimeline {
  notes: ActivityNote[];
  commits: ActivityCommit[];
  /** Without the entries that only say that somebody commented. */
  changes: WorkItemHistory[];
}

export interface TimelineWindow {
  limit: number;
  /** Nothing from before it. */
  since?: Date;
}

/** Work in the project's repositories that no item tells about. */
export interface LooseCommits {
  /** Newest first, up to the limit. Without merges, which bring no work of their own. */
  commits: ActivityCommit[];
  /** Also counts those left out because there are too many. */
  count: number;
  /**
   * The project has no repository, and the workspace has one that belongs to no project:
   * there may be commits nobody sees here.
   */
  mayMiss: boolean;
}

export interface ProjectActivity {
  /** The newest of each, for every item asked about that has one. */
  lastNotes: ActivityNote[];
  lastCommits: { workItemId: string; commit: ActivityCommit }[];
  /** The newest entry of every kind of change, for every item asked about. */
  lastChanges: ActivityChange[];
  /** When anything was last done to any of the project's items. */
  lastChangeAt: string | null;
  /** Of the newest commit that names an item, or that names none in a repository of the project. */
  lastCommitAt: string | null;
}

/**
 * What people and commits left behind in a project. Reads the whole project at
 * once, so a page never asks once per item.
 */
export interface ProjectActivityRepository {
  read(
    workspaceId: string,
    projectId: string,
    /** The items to know the latest of, usually those in progress. */
    itemIds: readonly string[],
  ): Promise<ProjectActivity>;

  readTimeline(
    workspaceId: string,
    projectId: string,
    window: TimelineWindow,
  ): Promise<ProjectTimeline>;

  /** Commits in the project's repositories that belong to no item at all. */
  readLooseCommits(
    workspaceId: string,
    projectId: string,
    window: TimelineWindow,
  ): Promise<LooseCommits>;
}
