export type WorkItemPriority = "LOW" | "MEDIUM" | "HIGH" | "URGENT";
export type WorkItemType = "EPIC" | "FEATURE" | "TASK" | "BUG";

export interface Workspace {
  id: string;
  name: string;
  slug?: string;
  ownerId?: string;
  membership?: {
    workspaceId: string;
    userId: string;
    role: "OWNER" | "ADMIN" | "DEVELOPER" | "VIEWER";
    joinedAt: string;
  };
  createdAt?: string;
  updatedAt?: string;
}

export interface WorkspaceMemberUser {
  id: string;
  displayName: string;
  email: string;
  avatarUrl?: string | null;
}

/** A membership row as the API returns it after a role change. */
export interface WorkspaceMembership {
  workspaceId: string;
  userId: string;
  role: "OWNER" | "ADMIN" | "DEVELOPER" | "VIEWER";
  joinedAt: string;
}

export interface WorkspaceMember extends WorkspaceMembership {
  user: WorkspaceMemberUser;
}

export interface Team {
  id: string;
  workspaceId: string;
  name: string;
  slug: string;
  createdAt?: string;
  updatedAt?: string;
}

export type ProjectStatus = "ACTIVE" | "ARCHIVED" | "PAUSED";

export interface Project {
  id: string;
  workspaceId: string;
  name: string;
  description?: string | null;
  status?: ProjectStatus;
  createdAt?: string;
  updatedAt?: string;
}

export interface Workflow {
  id: string;
  workspaceId: string;
  projectId?: string | null;
  name: string;
  isDefault: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface WorkflowState {
  id: string;
  workflowId: string;
  name: string;
  category?: string;
  position: number;
  isInitial: boolean;
  isTerminal: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface StateTransition {
  id: string;
  workflowId: string;
  fromStateId: string;
  toStateId: string;
  name?: string | null;
  requiredRole?: string | null;
  createdAt?: string;
}

export interface WorkflowDetails {
  workflow: Workflow;
  states: WorkflowState[];
  transitions: StateTransition[];
}

export interface WorkItem {
  id: string;
  /** What people call the item, as in CR-42; absent from an older API. */
  key?: string;
  workspaceId?: string;
  projectId?: string;
  title: string;
  description?: string | null;
  /** Stands for exactly this description; absent from an older API. */
  descriptionVersion?: string;
  type?: WorkItemType;
  status?: string;
  priority?: WorkItemPriority;
  workflowId?: string;
  workflowStateId?: string;
  assigneeUserId?: string | null;
  teamId?: string | null;
  parentId?: string | null;
  storyPoints?: number | null;
  /** A day such as 2027-01-31; see services/due-date. */
  dueDate?: string | null;
  /** The items of its project this one waits for; absent from an older API. */
  blockerIds?: string[];
  /** Since when it is only an idea. Null or absent for work. */
  ideaSince?: string | null;
  /** Since when somebody wants it done next; absent from an older API. */
  nextSince?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

/** The only facts about a person that comments and history carry. */
export interface PersonRef {
  id: string;
  displayName: string;
}

export interface Comment {
  id: string;
  workspaceId: string;
  workItemId: string;
  authorUserId: string;
  /** Null when the user can no longer be found; absent from an older API. */
  author?: PersonRef | null;
  content: string;
  /** Written by an assistant in the author's name. Absent from an older API. */
  byAssistant?: boolean;
  assistantName?: string | null;
  /** Asks for an answer nobody has given yet. */
  needsAnswer?: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface WorkItemHistory {
  id: string;
  workspaceId: string;
  workItemId: string;
  actorUserId: string;
  /** Null when the user can no longer be found; absent from an older API. */
  actor?: PersonRef | null;
  action: string;
  fromStateId?: string | null;
  toStateId?: string | null;
  fromAssigneeUserId?: string | null;
  toAssigneeUserId?: string | null;
  fromAssignee?: PersonRef | null;
  toAssignee?: PersonRef | null;
  /** What changed, on newer entries. Read it with readDetails. */
  metadataJson?: string | null;
  createdAt: string;
}

export interface StandingItem {
  id: string;
  key: string;
  type: WorkItemType;
  title: string;
  priority: WorkItemPriority;
  /** Absent from an older API. */
  dueDate?: string | null;
  /** The keys of what it still waits for; absent from an older API. */
  blockedBy?: string[];
  /** Somebody chose it to be done next; absent from an older API. */
  isNext?: boolean;
  state: string;
  assignee: string | null;
  /** Such as "CR-1 Payments". */
  partOf: string | null;
}

export interface StandingNote {
  text: string;
  by: string | null;
  /** Written by an assistant in that person's name. Absent from an older API. */
  byAssistant?: boolean;
  assistantName?: string | null;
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
  since: string | null;
  lastNote: StandingNote | null;
  lastCommit: StandingCommit | null;
  editedAt: string | null;
  hasNoTrace: boolean;
}

export type RecentEntry = {
  at: string;
  items: { id: string; key: string; title: string }[];
} & (
  | { kind: "note"; note: StandingNote }
  | { kind: "project-note"; note: StandingNote }
  | { kind: "commit"; commit: StandingCommit }
  /** About several items only when somebody created them in one go. */
  | {
      kind: "change";
      change: Pick<
        WorkItemHistory,
        | "action"
        | "actorUserId"
        | "actor"
        | "fromAssigneeUserId"
        | "fromAssignee"
        | "toAssigneeUserId"
        | "toAssignee"
        | "metadataJson"
      > & { fromState: string | null; toState: string | null };
    }
  | { kind: "decision"; decision: { id: string; title: string; status: DecisionStatus } }
);

/** Where a project was left. The assistant reads the same answer. */
export interface FinishedItem extends StandingItem {
  at: string;
}

/** What a project is about; `version` stands for exactly this text. */
export interface ProjectAbout {
  text: string;
  version: string;
}

interface ReleasedItem {
  id: string;
  key: string;
  title: string;
}

interface NamedRelease {
  id: string;
  name: string;
  releasedAt: string;
  by: string | null;
  byAssistant: boolean;
  assistantName: string | null;
}

/** One among those of all projects. */
export interface RecentRelease extends NamedRelease {
  projectId: string;
  projectName: string;
  itemCount: number;
}

/** A version somebody released by hand, not to be confused with a deployment. */
export interface ProjectRelease extends NamedRelease {
  canRemove: boolean;
  items: ReleasedItem[];
}

export interface ProjectReleases {
  /** Finished, and in no release yet. */
  unreleased: ReleasedItem[];
  /** Newest first. */
  releases: ProjectRelease[];
}

export interface ProjectStanding {
  /** Absent from an older API. */
  about?: ProjectAbout;
  counts: { done: number; doing: number; waiting: number; total: number };
  lastActivityAt: string | null;
  /** The last one. Outdated when work went on after it. */
  note: (StandingNote & { isOutdated: boolean }) | null;
  /** The one worked on last first; those without a trace at the end. */
  doing: OpenWork[];
  next: StandingItem[];
  /** Within about a month, newest first. */
  /**
   * Commits in the project's repositories that name no item, from after the note when
   * there is one. Newest first; `count` also counts those left out.
   */
  looseCommits: {
    commits: StandingCommit[];
    count: number;
    /** No repository belongs to the project, and one in the workspace to none. */
    mayMiss: boolean;
  };
  finished: FinishedItem[];
  /** Made as done within that month, so nobody knows when they were finished. */
  writtenDownDone: number;
  /** Newest first; `ideaCount` also counts those left out. */
  ideas: (StandingItem & { description: string | null; since: string })[];
  ideaCount: number;
  /** Newest first, without the note above. */
  recent: RecentEntry[];
  hasMoreRecent?: boolean;
  decisions: { id: string; title: string; status: DecisionStatus; decision: string }[];
}

/** One project among the others. Says the same as its standing. */
export interface ProjectGlance {
  id: string;
  key: string;
  name: string;
  counts: ProjectStanding["counts"];
  lastActivityAt: string | null;
  /** Its text is only the beginning. */
  note: ProjectStanding["note"];
  /** Where the work stopped, when somebody left a trace there. */
  stoppedAt: { id: string; key: string; title: string } | null;
}

/** The project worked on last comes first. */
export interface WorkspaceOverview {
  projects: ProjectGlance[];
  /** Also counts those that were too many to describe. */
  projectCount: number;
}

export interface WaitingItem {
  id: string;
  key: string;
  type: WorkItem["type"];
  title: string;
  priority: WorkItem["priority"];
  dueDate: string | null;
  assignee: string | null;
  project: { id: string; name: string };
}

/** What stands still until the signed-in person does something. */
export interface Waiting {
  questions: {
    id: string;
    /** Only the beginning. */
    text: string;
    by: string | null;
    byAssistant: boolean;
    assistantName: string | null;
    at: string;
    item: WaitingItem;
  }[];
  reviews: WaitingItem[];
  /** Can reach a day further than what is shown; the reader's own day decides. */
  dated: WaitingItem[];
  decisions: { id: string; title: string; project: { id: string; name: string } | null }[];
}

/** What is behind a work item: the decisions, the code, and where it runs. */
export interface ItemThread {
  decisions: {
    id: string;
    title: string;
    status: DecisionStatus;
    decision: string;
  }[];
  /** Opened last first; the count also covers older ones left out. Absent from an older API. */
  pullRequests?: ThreadPullRequest[];
  pullRequestCount?: number;
  /** Newest first; `commitCount` also counts older ones left out. */
  commits: ThreadCommit[];
  commitCount: number;
}

export interface ThreadPullRequest {
  id: string;
  number: number;
  title: string;
  /** OPEN, DRAFT, MERGED or CLOSED. */
  state: string;
  authorName: string;
  url: string;
  openedAt: string;
  /** When it was merged or closed. */
  closedAt: string | null;
}

export interface ThreadCommit {
  id: string;
  sha: string;
  message: string;
  authorName: string;
  committedAt: string;
  url: string;
  builds: {
    id: string;
    pipelineName: string;
    status: string;
    startedAt: string;
    deployments: {
      id: string;
      environment: string;
      status: string;
      deployedAt: string;
    }[];
  }[];
}

/** The signed-in person's own account. */
export interface Account {
  id: string;
  email: string;
  displayName: string;
  createdAt: string;
  isDemo: boolean;
}

/** Lets a tool such as Claude act for this person in one workspace. */
export interface AccessKey {
  id: string;
  workspaceId: string;
  workspaceName: string;
  name: string;
  lastUsedAt: string | null;
  createdAt: string;
}

/** An assistant this person let in, for one workspace. */
export interface AssistantConnection {
  id: string;
  workspaceId: string;
  workspaceName: string;
  clientName: string;
  lastUsedAt: string | null;
  createdAt: string;
}

/** An assistant that wants to be let in. */
export interface AssistantAsking {
  /** What it calls itself. Nobody checked it. */
  clientName: string;
  /** What the others in the workspace will read. */
  shownAs: string;
  receiver: "claude.ai" | "this computer";
  declineTo: string;
  isDemo: boolean;
}

export interface ConnectedRepository {
  id: string;
  name: string;
  externalId: string;
  url: string;
  /** Its commits show up on that project's status; null until somebody chooses one. */
  projectId: string | null;
  createdAt: string;
  /** When GitHub last reached its webhook; null until it does. */
  lastDeliveryAt: string | null;
  commitCount: number;
  /** Whether its commits move the items they name. */
  movesItems: boolean;
}

export interface ConnectedRepositories {
  /** Newest first. */
  repositories: ConnectedRepository[];
  /** False in the demo, whatever the role. */
  canConnect: boolean;
}

/** What to enter on GitHub. */
export interface RepositoryWebhook {
  path: string;
  secret: string;
}

export type DecisionStatus = "PROPOSED" | "ACCEPTED" | "REJECTED" | "DEPRECATED";
export type DecisionMove = "accept" | "reject" | "deprecate";

export interface DecisionSummary {
  id: string;
  /** Null when it applies to the whole workspace. */
  projectId: string | null;
  title: string;
  status: DecisionStatus;
  createdByUserId: string;
  /** Proposed by an assistant in that person's name. Absent from an older API. */
  byAssistant?: boolean;
  assistantName?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DecisionRecord extends DecisionSummary {
  context: string;
  decision: string;
  consequences: string;
}

/** With the work it explains, as the server sends one decision. */
export interface Decision extends DecisionRecord {
  workItems: { id: string; projectId: string; title: string }[];
}

export interface DeliveryMetrics {
  from: string;
  to: string;
  deployments: number;
  deploymentsPerWeek: number;
  /** Null when no commit reached production for the first time. */
  medianLeadTimeMs: number | null;
  leadTimeCommits: number;
}

/** One time a commit reached production. */
export interface Release {
  id: string;
  deployedAt: string;
  isFirst: boolean;
  leadTimeMs: number | null;
  commit: {
    id: string;
    sha: string;
    message: string;
    authorName: string;
    url: string;
    workItems: { id: string; projectId: string; title: string }[];
  };
}

/** What a key such as CR-42 stands for. */
export interface ItemRef {
  id: string;
  key: string;
  title: string;
  projectId: string;
}

export interface SearchItemRef {
  id: string;
  key: string;
  title: string;
  project: { id: string; name: string };
}

/** At most 20 of each kind. `more` names the kinds of which there are others. */
export interface SearchResult {
  items: (SearchItemRef & {
    type: WorkItemType;
    state: string;
    isIdea: boolean;
    excerpt: string | null;
  })[];
  comments: {
    id: string;
    excerpt: string;
    by: string;
    byAssistant?: boolean;
    assistantName?: string | null;
    at: string;
    item: SearchItemRef;
  }[];
  notes: {
    id: string;
    excerpt: string;
    by: string;
    byAssistant?: boolean;
    assistantName?: string | null;
    at: string;
    project: { id: string; name: string };
  }[];
  commits: {
    id: string;
    sha: string;
    excerpt: string;
    by: string;
    at: string;
    url: string;
    items: SearchItemRef[];
  }[];
  decisions: { id: string; title: string; status: string; excerpt: string }[];
  more: ("items" | "comments" | "notes" | "commits" | "decisions")[];
}

export interface MyWorkItem {
  id: string;
  key: string;
  type: WorkItemType;
  title: string;
  priority: WorkItemPriority;
  /** Absent from an older API. */
  dueDate?: string | null;
  /** The keys of what it still waits for; absent from an older API. */
  blockedBy?: string[];
  /** Somebody chose it to be done next; absent from an older API. */
  isNext?: boolean;
  state: string;
  project: { id: string; name: string };
}

export interface MyWork {
  doing: MyWorkItem[];
  waiting: MyWorkItem[];
}

export interface NewWorkItemInput {
  title: string;
  type: WorkItemType;
  description?: string;
  priority?: WorkItemPriority;
  assigneeUserId?: string;
  parentId?: string;
  /** Something to think about, which is not work yet. */
  isIdea?: boolean;
}

export interface UpdateWorkItemInput {
  type?: WorkItemType;
  isIdea?: boolean;
  isNext?: boolean;
  title?: string;
  description?: string | null;
  priority?: WorkItemPriority;
  storyPoints?: number | null;
  /** A day such as 2027-01-31; see services/due-date. */
  dueDate?: string | null;
  assigneeUserId?: string | null;
  teamId?: string | null;
  parentId?: string | null;
  /** What the writer had in front of them. A newer one refuses the save. */
  seen?: { title?: string; descriptionVersion?: string; assigneeUserId?: string | null };
}

/** One change to several items. */
export type ItemsChange =
  | { targetStateId: string }
  | { drop: { reason?: string } }
  | { priority: WorkItemPriority }
  | { assigneeUserId: string | null }
  | { dueDate: string | null };

export interface ChangedItems {
  changed: WorkItem[];
  unchangedCount: number;
  refused: { itemId: string; reason: string }[];
}

export type WorkspaceRole = "OWNER" | "ADMIN" | "DEVELOPER" | "VIEWER";

export type InvitationStatus = "PENDING" | "ACCEPTED" | "EXPIRED" | "REVOKED";

/** The API never exposes the token hash; the raw token appears only in CreatedInvitation. */
export interface WorkspaceInvitation {
  id: string;
  workspaceId: string;
  email: string;
  role: WorkspaceRole;
  status: InvitationStatus;
  expiresAt: string;
  invitedByUserId: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreatedInvitation {
  invitation: WorkspaceInvitation;
  /** Shown once. Share it as a link; it cannot be retrieved again. */
  token: string;
}

export interface InvitationPreview extends WorkspaceInvitation {
  workspace: {
    id: string;
    name: string;
    slug: string;
  };
}

export interface AcceptedInvitation {
  workspace: {
    id: string;
    name: string;
    slug: string;
    createdAt: string;
    updatedAt: string;
  };
  membership: {
    workspaceId: string;
    userId: string;
    role: WorkspaceRole;
    joinedAt: string;
  };
}
