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

export interface ProjectActivity {
  /** The newest of each, for every item asked about that has one. */
  lastNotes: ActivityNote[];
  lastCommits: { workItemId: string; commit: ActivityCommit }[];
  /** The newest entry of every kind of change, for every item asked about. */
  lastChanges: ActivityChange[];
  /** When anything was last done to any of the project's items. */
  lastChangeAt: string | null;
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
}
