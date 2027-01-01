import type { ArchitectureService } from "../architecture/services/architecture.service.js";
import type {
  ProjectStandingService,
  StandingChange,
  StandingCommit,
  StandingItem,
  StandingNote,
} from "../project-standing/project-standing.service.js";
import type {
  ProjectReleases,
  ProjectReleasesService,
} from "../project-standing/project-releases.service.js";
import type { ItemThreadRepository } from "../traceability/item-thread.js";
import type { ProjectRepository } from "../projects/project.repository.js";
import type { Project } from "../projects/project.types.js";
import type { CommentRepository } from "../work-management/repositories/comment.repository.js";
import type { WorkItemRepository } from "../work-management/repositories/work-item.repository.js";
import { DROPPED_STATE } from "../work-management/repositories/workflow.repository.js";
import type { WorkflowRepository } from "../work-management/repositories/workflow.repository.js";
import {
  readHistoryDetails,
  type ChangedVia,
  type FieldChange,
} from "../work-management/history-details.js";
import { ItemsChanger, type ItemsChange } from "../work-management/services/items-changer.js";
import type { WorkItemService } from "../work-management/services/work-item.service.js";
import type {
  WorkflowState,
  WorkItem,
  WorkItemPriority,
  WorkItemType,
} from "../work-management/work-management.types.js";
import type { SearchRepository } from "../search/search.repository.js";
import type { WorkspaceService } from "../workspaces/services/workspace.service.js";
import {
  hasMinimumRole,
  type WorkspaceMemberWithUser,
  type WorkspaceRole,
} from "../workspaces/workspace.types.js";
import { openBlockers } from "../work-management/blockers.js";
import { aboutOf, describeProject } from "../projects/describe-project.js";
import { fillFromRepository } from "./fill-from-repository.js";
import { Refusal, refusalText } from "./refusal.js";

export interface AssistantDependencies {
  workspaceService: WorkspaceService;
  workItemService: WorkItemService;
  architectureService: ArchitectureService;
  projectStandingService: ProjectStandingService;
  projectReleasesService: ProjectReleasesService;
  threads: ItemThreadRepository;
  search?: SearchRepository | undefined;
  projects: ProjectRepository;
  workItems: WorkItemRepository;
  workflows: WorkflowRepository;
  comments: CommentRepository;
}

export interface NewItem {
  /** A name for this item, so later ones in the same call can sit under it. */
  ref?: string | undefined;
  type: WorkItemType;
  title: string;
  description?: string | undefined;
  priority?: WorkItemPriority | undefined;
  story_points?: number | undefined;
  due_date?: string | undefined;
  idea?: boolean | undefined;
  /** The state it is in already, by name. */
  state?: string | undefined;
  assignee?: string | undefined;
  /** An item key, or the `ref` of an earlier item. */
  parent?: string | undefined;
}

export interface ItemFilter {
  project?: string | undefined;
  text?: string | undefined;
  type?: WorkItemType | undefined;
  state?: string | undefined;
  priority?: WorkItemPriority | undefined;
  assignee?: string | undefined;
  limit: number;
}

export interface ItemChanges {
  type?: WorkItemType | undefined;
  title?: string | undefined;
  description?: string | null | undefined;
  description_version?: string | undefined;
  priority?: WorkItemPriority | undefined;
  story_points?: number | null | undefined;
  due_date?: string | null | undefined;
  assignee?: string | null | undefined;
  parent?: string | null | undefined;
  do_next?: boolean | undefined;
}

/** One of the first four, the same for all of them. */
export interface SharedChange {
  state?: string | undefined;
  priority?: WorkItemPriority | undefined;
  assignee?: string | null | undefined;
  due_date?: string | null | undefined;
  reason?: string | undefined;
}

export interface NewDecision {
  title: string;
  context: string;
  decision: string;
  consequences: string;
  project?: string | undefined;
  items?: string[] | undefined;
}

/** Changes told at once when somebody asks since when. */
const MAX_CHANGES = 100;

/** Reads like a state, so an assistant needs no extra tool for ideas. */
const IDEA = "Idea";

const PULL_REQUEST_STATES = {
  OPEN: "open",
  DRAFT: "open, still a draft",
  MERGED: "merged",
  CLOSED: "closed without merging",
} as const;

const FINISHED_LISTED = 30;
const same = (one: string, other: string): boolean =>
  one.trim().toLowerCase() === other.trim().toLowerCase();
const signature = ({
  by,
  byAssistant,
  assistantName,
}: Pick<StandingNote, "by" | "byAssistant" | "assistantName">): string =>
  `${by ?? "Someone"}${byAssistant ? ` through ${assistantName ?? "an assistant"}` : ""}`;
const day = (timestamp: string): string => timestamp.slice(0, 10);
const list = (lines: string[], whenEmpty: string): string =>
  lines.length === 0 ? whenEmpty : lines.map((line) => `- ${line}`).join("\n");

/** Of a longer text only how it begins, where many are listed. */
const GLANCE = 200;
const itemCount = (count: number): string => (count === 1 ? "1 item" : `${count} items`);
const inOneLine = (text: string): string => {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > GLANCE ? `${line.slice(0, GLANCE).trimEnd()}…` : line;
};

const fromTo = (from: string | number | null, to: string | number | null): string =>
  `from ${from ?? "nothing"} to ${to ?? "nothing"}`;

/** Nothing until somebody releases: not every project has versions. */
function describeReleases({ releases, unreleased }: ProjectReleases): string[] {
  const [last] = releases;
  if (!last) return [];
  const listed = unreleased.slice(0, FINISHED_LISTED);
  return [
    "",
    `Last release: "${last.name}" on ${day(last.releasedAt)} by ${signature(last)}, ${itemCount(last.items.length)}. Finished and not released yet:`,
    list(listed.map(({ key, title }) => `${key} "${title}"`), "Nothing.") +
      (unreleased.length > listed.length ? `\n(${unreleased.length - listed.length} more)` : ""),
  ];
}

function describeField(field: FieldChange, change: StandingChange): string {
  switch (field.field) {
    case "state":
      return `as ${field.to}`;
    case "idea":
      return field.to ? "put with the ideas" : "made real work";
    case "next":
      return field.to ? "chosen to be done next" : "no longer chosen to be done next";
    case "description":
      return field.isEmptyNow ? "description removed" : `description ${field.from ? "changed" : "written"}`;
    case "assignee":
      return `assignee ${fromTo(change.fromAssignee?.displayName ?? null, change.toAssignee?.displayName ?? null)}`;
    case "title":
      return `renamed from "${field.from}"`;
    case "blockedBy":
      return field.to ? `blocked by ${field.to}` : `no longer blocked by ${field.from}`;
    case "dueDate":
      return `due date ${fromTo(field.from, field.to)}`;
    default:
      return `${field.field === "storyPoints" ? "points" : field.field} ${fromTo(field.from, field.to)}`;
  }
}

/** Such as "moved from Backlog to Done by Ada through an assistant". */
function describeChange(change: StandingChange): string {
  const { changes, isByAssistant, assistantName, commit } = readHistoryDetails(change.metadataJson);
  const by = commit
    ? `commit ${commit.sha.slice(0, 7)} by ${commit.by}`
    : signature({
        by: change.actor?.displayName ?? null,
        byAssistant: isByAssistant,
        assistantName,
      });
  switch (change.action) {
    case "CREATED":
      if (changes.some(({ field }) => field === "idea")) return `written down as an idea by ${by}`;
      return `${["created", ...changes.map((field) => describeField(field, change))].join(" ")} by ${by}`;
    case "TRANSITIONED":
      return `moved ${fromTo(change.fromState, change.toState)} by ${by}`;
    default:
      return `${changes.map((field) => describeField(field, change)).join(", ") || "details changed"} by ${by}`;
  }
}

/**
 * What an assistant such as Claude can do for one person in one workspace. It
 * speaks in the names people use (CR-42, "In Progress", "Priya") and answers in
 * text. Everything goes through the same services as the web app, as that person,
 * so it can never do more than they can. Made anew for each request.
 */
export class WorkspaceAssistant {
  private members: Promise<WorkspaceMemberWithUser[]> | undefined;
  private readonly states = new Map<string, Promise<WorkflowState[]>>();

  private constructor(
    private readonly deps: AssistantDependencies,
    private readonly workspaceId: string,
    private readonly workspaceName: string,
    private readonly userId: string,
    private readonly role: WorkspaceRole,
    private readonly assistantName: string | null,
  ) {}

  /** How the history remembers that it was not the person at the screen. */
  private get via(): ChangedVia {
    return this.assistantName ? { assistant: this.assistantName } : "assistant";
  }

  /** Throws when the person is not a member. */
  static async open(
    deps: AssistantDependencies,
    holder: { workspaceId: string; userId: string; assistantName?: string | null },
  ): Promise<WorkspaceAssistant> {
    const { name, membership } = await deps.workspaceService.getWorkspaceForUser(
      holder.workspaceId,
      holder.userId,
    );
    return new WorkspaceAssistant(
      deps,
      holder.workspaceId,
      name,
      holder.userId,
      membership.role,
      holder.assistantName ?? null,
    );
  }

  /** The services check roles too, but not all of them do so for every change. */
  requireEditor(): void {
    if (!hasMinimumRole(this.role, "DEVELOPER")) {
      throw new Refusal(
        "The person you act for can only look at this workspace. An owner or admin can change their role.",
      );
    }
  }

  // ---------------------------------------------------------------- reading

  async describeWorkspace(): Promise<string> {
    const [projects, overview, waiting, members, workflow] = await Promise.all([
      this.deps.projects.findAllByWorkspaceId(this.workspaceId),
      this.deps.projectStandingService.describeAll(this.workspaceId),
      this.deps.projectStandingService.describeWaiting({
        workspaceId: this.workspaceId,
        userId: this.userId,
        role: this.role,
      }),
      this.listMembers(),
      this.deps.workflows.findDefaultWorkflow(this.workspaceId),
    ]);
    const states = workflow ? await this.statesOf(workflow.id) : [];
    const glances = new Map(overview.projects.map((glance) => [glance.id, glance]));
    const inShort = (projectId: string): string => {
      const glance = glances.get(projectId);
      if (!glance) return "";
      const { counts, lastActivityAt, note, stoppedAt } = glance;
      return [
        "",
        counts.total === 0
          ? "no work recorded"
          : `${counts.done} of ${counts.total} done, ${counts.doing} in progress`,
        ...(lastActivityAt ? [`last activity ${day(lastActivityAt)}`] : []),
        ...(stoppedAt ? [`worked on last: ${stoppedAt.key}`] : []),
        ...(note ? ["has a note on where it was left"] : []),
      ].join(" | ");
    };

    return [
      `Workspace: ${this.workspaceName}`,
      `You act for ${await this.nameOf(this.userId)}, who is ${this.role} here.`,
      "",
      "Projects:",
      list(
        projects.map(
          ({ id, key, name, status, description }) =>
            `${key}: ${name} (${status})${description ? ` - ${inOneLine(description)}` : ""}${inShort(id)}`,
        ),
        "None yet. create_project makes one.",
      ),
      "",
      "Waits for the person you act for:",
      list(
        [
          ...waiting.questions.map(
            ({ item: { key, title }, text }) =>
              `to answer on ${key} ${title}: ${text.replace(/\s+/g, " ")}`,
          ),
          ...waiting.reviews.map(({ key, title }) => `to review: ${key} ${title}`),
          ...waiting.dated.map(({ key, title, dueDate }) => `due ${dueDate}: ${key} ${title}`),
          ...waiting.decisions.map(({ title }) => `to accept or reject: ${title}`),
        ],
        "Nothing.",
      ),
      "",
      "People:",
      list(members.map(({ user, role }) => `${user.displayName} (${role})`), "Nobody."),
      "",
      `States of work: ${states.map(({ name }) => name).join(", ") || "set up with the first item"}`,
    ].join("\n");
  }

  async describeProject(projectName: string, changesSince?: string): Promise<string> {
    const project = await this.findProject(projectName);
    const [standing, released] = await Promise.all([
      this.deps.projectStandingService.describe(
        this.workspaceId,
        project.id,
        changesSince ? { limit: MAX_CHANGES, since: new Date(changesSince) } : undefined,
      ),
      this.deps.projectReleasesService.list(this.viewerOf(project)),
    ]);
    if (!standing || !released) throw new Refusal(`${project.key} was deleted a moment ago.`);
    const { counts, doing, next, finished, ideas, ideaCount, recent, groups, decisions } = standing;
    const signed = (note: StandingNote) => `${signature(note)} on ${day(note.at)}`;

    const line = (item: StandingItem) =>
      [
        `${item.key} ${item.type} "${item.title}"`,
        ...(item.isNext ? ["do next"] : []),
        item.priority,
        item.assignee ?? "unassigned",
        ...(item.dueDate ? [`due ${item.dueDate}`] : []),
        ...(item.blockedBy.length > 0 ? [`blocked by ${item.blockedBy.join(", ")}`] : []),
        ...(item.partOf ? [`part of ${item.partOf}`] : []),
      ].join(" | ");
    const note = (note: StandingNote) => `${signed(note)}: ${note.text}`;
    const commit = ({ sha, by, at, message }: StandingCommit) =>
      `${sha.slice(0, 7)} by ${by} on ${day(at)}: ${message.split("\n")[0]}`;
    const more = (count: number, shown: readonly unknown[]) =>
      count > shown.length ? `\n(${count - shown.length} more; find_items lists them)` : "";

    return [
      `${project.key}: ${project.name} (${project.status})`,
      ...(project.description
        ? [
            `About this project (description_version ${aboutOf(project).version}):`,
            project.description,
            "",
          ]
        : []),
      counts.total === 0
        ? `No work is recorded yet.${ideaCount === 0 && hasMinimumRole(this.role, "DEVELOPER") ? ` If there is a repository for this project, offer to fill the project from it. How: ${fillFromRepository(project.key)}` : ""}`
        : `${counts.done} of ${counts.total} items done, ${counts.doing} in progress, ${counts.waiting} not started. Items that only group others are not counted.`,
      ...(standing.lastActivityAt ? [`Last activity ${day(standing.lastActivityAt)}.`] : []),
      ...(standing.note
        ? [
            "",
            `Where it was left, written by ${signed(standing.note)}${standing.note.isOutdated ? ". Work went on after this note, so check it against the rest" : ""}:`,
            standing.note.text,
          ]
        : []),
      "",
      "In progress, the one worked on last first:",
      list(
        doing.map((item) =>
          [
            `${line(item)}${item.since ? ` | ${item.state} since ${day(item.since)}` : ""}`,
            ...(item.lastNote ? [`  Last note, ${note(item.lastNote)}`] : []),
            ...(item.lastCommit ? [`  Last commit, ${commit(item.lastCommit)}`] : []),
            ...(item.editedAt ? [`  Details edited on ${day(item.editedAt)}`] : []),
            ...(item.hasNoTrace
              ? ["  No note, no commit, and no edit since it was moved here. Nobody recorded whether it was really begun: ask."]
              : []),
          ].join("\n"),
        ),
        "Nothing.",
      ) + more(counts.doing, doing),
      "",
      next.some(({ isNext }) => isNext)
        ? 'Not started. First what somebody chose to be done next ("do next"), then the most urgent:'
        : "Not started, most urgent first:",
      list(next.map(line), "Nothing.") + more(counts.waiting, next),
      ...(standing.looseCommits.count > 0
        ? [
            "",
            `Commits that name no item${standing.note ? ", since that note" : ""}, newest first. This work is on no list:`,
            list(standing.looseCommits.commits.map(commit), ""),
            ...(standing.looseCommits.count > standing.looseCommits.commits.length
              ? [`(${standing.looseCommits.count - standing.looseCommits.commits.length} older ones are left out.)`]
              : []),
          ]
        : []),
      ...(standing.looseCommits.mayMiss
        ? [
            "",
            "No repository belongs to this project yet, so commits that name no item are not known here. An admin chooses it on the GitHub page.",
          ]
        : []),
      "",
      "Finished in the last 30 days, newest first:",
      list(
        finished
          .slice(0, FINISHED_LISTED)
          .map((item) => `${item.key} "${item.title}" on ${day(item.at)}${item.assignee ? `, ${item.assignee}` : ""}`),
        "Nothing.",
      ) + more(finished.length, finished.slice(0, FINISHED_LISTED)),
      ...(standing.writtenDownDone > 0
        ? [`(${standing.writtenDownDone} more were written down as done already, so nobody knows when they were finished.)`]
        : []),
      ...describeReleases(released),
      "",
      "Ideas, newest first. Nobody decided to do these, and they are not counted above:",
      list(
        ideas.map(
          ({ key, title, description }) =>
            `${key} "${title}"${description ? `: ${description}` : ""}`,
        ),
        "None.",
      ) + more(ideaCount, ideas),
      "",
      changesSince ? `What happened since ${changesSince}, newest first:` : "What happened last:",
      list(
        recent.map((entry) => {
          const about = entry.items.map(({ key }) => key).join(", ");
          switch (entry.kind) {
            case "note":
              return `${about}, note by ${note(entry.note)}`;
            case "project-note":
              return `Earlier note on the project by ${signed(entry.note)}: ${entry.note.text}`;
            case "commit":
              return `${about}, commit ${commit(entry.commit)}`;
            case "change":
              return `${entry.items.length === 1 ? `${about} "${entry.items[0]!.title}"` : about}, ${describeChange(entry.change)} on ${day(entry.at)}`;
            case "decision":
              return `Decision "${entry.decision.title}", ${entry.decision.status} on ${day(entry.at)}`;
          }
        }),
        changesSince ? "Nothing." : "Nothing is recorded.",
      ) +
        (standing.hasMoreRecent
          ? `\n(More happened before that${changesSince ? "; the newest are listed" : "; give changes_since to see it"}.)`
          : ""),
      "",
      "Epics:",
      list(
        groups.map(({ key, title, done, total }) => `${key} ${title}: ${done} of ${total} done`),
        "None.",
      ),
      "",
      "Decisions (REJECTED means: do not propose it again without a new reason):",
      list(
        decisions.map(({ title, status, decision }) => `${title} (${status}): ${decision}`),
        "None.",
      ),
    ].join("\n");
  }

  async findItems(filter: ItemFilter): Promise<string> {
    const project = filter.project ? await this.findProject(filter.project) : undefined;
    const assignee = !filter.assignee
      ? undefined
      : same(filter.assignee, "nobody")
        ? null
        : await this.findPerson(filter.assignee);
    const text = filter.text?.trim().toLowerCase();

    const items = await this.deps.workItems.findByWorkspace(this.workspaceId, project?.id);
    const found: WorkItem[] = [];
    for (const item of items) {
      if (filter.type && item.type !== filter.type) continue;
      if (filter.priority && item.priority !== filter.priority) continue;
      if (assignee !== undefined && item.assigneeUserId !== assignee) continue;
      if (text && !`${item.key} ${item.title} ${item.description ?? ""}`.toLowerCase().includes(text)) continue;
      if (filter.state && !same(await this.stateName(item), filter.state)) continue;
      found.push(item);
    }

    const shown = found.slice(0, filter.limit);
    const lines = await Promise.all(shown.map((item) => this.line(item)));
    return (
      list(lines, "No item matches.") +
      (found.length > shown.length
        ? `\n(${found.length - shown.length} more match; narrow the search)`
        : "")
    );
  }

  /** Everything somebody wrote, not only the items. */
  async search(text: string): Promise<string> {
    if (!this.deps.search) throw new Refusal("There is no search here.");
    const found = await this.deps.search.search(this.workspaceId, text);
    const part = (kind: (typeof found.more)[number], title: string, lines: string[]): string[] =>
      lines.length === 0
        ? []
        : [`${title}${found.more.includes(kind) ? ` (the first ${lines.length}, more match)` : ""}:`, list(lines, ""), ""];
    const answer = [
      ...part("items", "Items", found.items.map(
        ({ key, type, title, state, isIdea, project, excerpt }) =>
          `${key} ${type} "${title}" | ${isIdea ? IDEA : state} | ${project.name}${excerpt ? ` | ${excerpt}` : ""}`,
      )),
      ...part("comments", "Comments", found.comments.map(
        ({ item, at, excerpt, ...author }) => `${item.key} "${item.title}", ${signature(author)}, ${day(at)}: ${excerpt}`,
      )),
      ...part("notes", "Notes on where a project was left", found.notes.map(
        ({ project, at, excerpt, ...author }) => `${project.name}, ${signature(author)}, ${day(at)}: ${excerpt}`,
      )),
      ...part("commits", "Commits", found.commits.map(
        ({ sha, by, at, excerpt, items }) =>
          `${sha.slice(0, 7)} by ${by}, ${day(at)}${items.length > 0 ? ` (${items.map(({ key }) => key).join(", ")})` : ""}: ${excerpt}`,
      )),
      ...part("decisions", "Decisions", found.decisions.map(
        ({ title, status, excerpt }) => `${title} (${status}): ${excerpt}`,
      )),
    ];
    return answer.length === 0
      ? "Nothing has all of these words in it. Try fewer words."
      : answer.join("\n").trim();
  }

  async describeItem(key: string): Promise<string> {
    const item = await this.findItem(key);
    const [parent, children, blockers, blocked, comments, thread, next] = await Promise.all([
      item.parentId ? this.deps.workItems.findById(this.workspaceId, item.parentId) : null,
      this.deps.workItems.findChildren(this.workspaceId, item.id),
      this.deps.workItems.findByIds(this.workspaceId, item.blockerIds),
      this.deps.workItems.findBlockedBy(this.workspaceId, item.id),
      this.deps.comments.findByWorkItem(this.workspaceId, item.id),
      this.deps.threads.findByWorkItem(this.workspaceId, item.id),
      this.reachableStates(item),
    ]);

    const asked = key.trim().toUpperCase();
    return [
      await this.line(item),
      ...(asked === item.key ? [] : [`It was ${asked} before it moved to another project. Use ${item.key} now.`]),
      `Reported by ${await this.nameOf(item.reporterUserId)} on ${day(item.createdAt)}, last changed ${day(item.updatedAt)}.`,
      `Can move to: ${next.join(", ") || "nothing"}`,
      ...(parent ? [`Part of: ${parent.key} ${parent.title}`] : []),
      "",
      `Description (description_version ${item.descriptionVersion}):`,
      item.description?.trim() || "None.",
      "",
      "Items below it:",
      list(await Promise.all(children.map((child) => this.line(child))), "None."),
      ...(blockers.length > 0
        ? ["", "Blocked by, until each is done:", list(await Promise.all(blockers.map((one) => this.line(one))), "")]
        : []),
      ...(blocked.length > 0
        ? ["", "These wait for it:", list(await Promise.all(blocked.map((one) => this.line(one))), "")]
        : []),
      ...(thread.decisions.length > 0
        ? [
            "",
            "Decisions about it:",
            list(
              thread.decisions.map(({ title, status, decision }) => `${title} (${status}): ${decision}`),
              "",
            ),
          ]
        : []),
      ...(thread.pullRequests.length > 0
        ? [
            "",
            thread.pullRequestCount > thread.pullRequests.length
              ? `Pull requests, the newest ${thread.pullRequests.length} of ${thread.pullRequestCount}:`
              : "Pull requests:",
            list(
              thread.pullRequests.map(
                ({ number, title, state, authorName, openedAt, closedAt, url }) =>
                  `#${number} ${title} (${PULL_REQUEST_STATES[state]}${closedAt ? ` on ${day(closedAt)}` : ""}), opened by ${authorName || "somebody"} on ${day(openedAt)}: ${url}`,
              ),
              "",
            ),
          ]
        : []),
      ...(thread.commits.length > 0
        ? [
            "",
            thread.commitCount > thread.commits.length
              ? `Commits, the newest ${thread.commits.length} of ${thread.commitCount}:`
              : "Commits:",
            list(
              thread.commits.map(
                ({ sha, authorName, committedAt, message }) =>
                  `${sha.slice(0, 7)} by ${authorName} on ${day(committedAt)}: ${message.split("\n")[0]}`,
              ),
              "",
            ),
          ]
        : []),
      "",
      "Comments:",
      list(
        await Promise.all(
          comments.map(
            async ({ authorUserId, createdAt, content, needsAnswer, ...author }) =>
              `${signature({ ...author, by: await this.nameOf(authorUserId) })}, ${day(createdAt)}${needsAnswer ? " (waits for an answer)" : ""}: ${content}`,
          ),
        ),
        "None.",
      ),
    ].join("\n");
  }

  // --------------------------------------------------------------- changing

  async createProject(name: string, description?: string): Promise<string> {
    const existing = await this.deps.projects.findAllByWorkspaceId(this.workspaceId);
    const twin = existing.find((project) => same(project.name, name));
    if (twin) throw new Refusal(`There is already a project with this name: ${twin.key}.`);

    const project = await this.deps.projects.create({
      workspaceId: this.workspaceId,
      name: name.trim(),
      ...(description?.trim() && { description: description.trim() }),
    });
    return `Created project ${project.key}: ${project.name}. Its items will be called ${project.key}-1, ${project.key}-2 and so on.`;
  }

  async writeAbout(name: string, text: string, seenVersion?: string): Promise<string> {
    const project = await this.findProject(name);
    if (project.description?.trim() && !seenVersion) {
      throw new Refusal(
        `${project.key} has a description already. Read it with get_project_status, keep what others wrote, and send its description_version along. Nothing was changed.`,
      );
    }
    const result = await describeProject(this.deps.projects, {
      workspaceId: this.workspaceId,
      projectId: project.id,
      text,
      seenVersion: seenVersion ?? aboutOf(project).version,
    });
    if (!result?.isSaved) {
      throw new Refusal(
        `The description of ${project.key} changed after you read it. Read it again with get_project_status. Nothing was changed.`,
      );
    }
    return `Described ${project.key}: ${project.name}. The description_version is now ${result.about.version}.`;
  }

  /** Adds what it can and says what happened to each one. */
  async createItems(
    projectName: string,
    items: NewItem[],
  ): Promise<{ text: string; isError: boolean }> {
    const project = await this.findProject(projectName);
    const known = new Map(
      (await this.deps.workItems.findByWorkspace(this.workspaceId, project.id)).map(
        (item) => [item.title.trim().toLowerCase(), item],
      ),
    );
    const byRef = new Map<string, WorkItem>();
    const lines: string[] = [];
    let refused = 0;

    for (const wanted of items) {
      const title = wanted.title.trim();
      const twin = known.get(title.toLowerCase());
      if (twin) {
        // Asking twice must not fill the board twice.
        if (wanted.ref) byRef.set(wanted.ref, twin);
        const where = twin.ideaSince ? "an idea" : `in ${await this.stateName(twin)}`;
        lines.push(`Skipped "${title}": it is already here as ${twin.key}, ${where}.`);
        continue;
      }

      try {
        const parent = wanted.parent
          ? (byRef.get(wanted.parent) ?? (await this.findItem(wanted.parent)))
          : undefined;
        const item = await this.deps.workItemService.createWorkItem({
          workspaceId: this.workspaceId,
          projectId: project.id,
          actorUserId: this.userId,
          type: wanted.type,
          title,
          description: wanted.description,
          priority: wanted.priority,
          storyPoints: wanted.story_points,
          dueDate: wanted.due_date,
          isIdea: wanted.idea,
          stateName: wanted.state,
          parentId: parent?.id,
          assigneeUserId: wanted.assignee && (await this.findPerson(wanted.assignee)),
          via: this.via,
        });
        known.set(title.toLowerCase(), item);
        if (wanted.ref) byRef.set(wanted.ref, item);
        lines.push(`Created ${await this.line(item)}`);
      } catch (error) {
        const reason = refusalText(error);
        if (reason === null) throw error;
        refused += 1;
        lines.push(`Not created "${title}": ${reason}`);
      }
    }
    return { text: list(lines, "Nothing to do."), isError: refused === items.length };
  }

  async updateItem(
    key: string,
    { description_version: seenVersion, ...changes }: ItemChanges,
  ): Promise<string> {
    if (Object.values(changes).every((value) => value === undefined)) {
      throw new Refusal("Say what to change. To change the state, use move_item.");
    }
    const item = await this.findItem(key);
    const { assignee, parent } = changes;

    // The description is replaced as a whole, so it must have been read first.
    if (
      changes.description !== undefined &&
      item.description?.trim() &&
      seenVersion !== item.descriptionVersion
    ) {
      throw new Refusal(
        `${item.key} has a description ${seenVersion ? "that changed after you read it" : "you may not have read"}. Read it with get_item, keep what others wrote, and send its description_version along. Nothing was changed.`,
      );
    }

    const updated = await this.deps.workItemService.updateWorkItem({
      workspaceId: this.workspaceId,
      workItemId: item.id,
      actorUserId: this.userId,
      type: changes.type,
      title: changes.title,
      description: changes.description,
      priority: changes.priority,
      storyPoints: changes.story_points,
      dueDate: changes.due_date,
      assigneeUserId: assignee ? await this.findPerson(assignee) : assignee,
      parentId: parent ? (await this.findItem(parent)).id : parent,
      isNext: changes.do_next,
      seen: { descriptionVersion: item.descriptionVersion },
      via: this.via,
    });
    const had = item.assigneeUserId;
    return `Changed ${await this.line(updated)}${
      had && had !== this.userId && had !== updated.assigneeUserId
        ? `\nUntil now it was assigned to ${await this.nameOf(had)}. Say so to the person.`
        : ""
    }${
      changes.description === undefined
        ? ""
        : `\nThe description_version is now ${updated.descriptionVersion}.`
    }`;
  }

  /** One change for several items of a project. What refuses one item stops no other. */
  async changeItems(
    keys: string[],
    wanted: SharedChange,
  ): Promise<{ text: string; isError: boolean }> {
    const given = [wanted.state, wanted.priority, wanted.assignee, wanted.due_date];
    if (given.filter((value) => value !== undefined).length !== 1) {
      throw new Refusal("Give exactly one of state, priority, assignee and due_date. Another change takes another call.");
    }
    const wantedKeys = [...new Set(keys.map((key) => key.trim().toUpperCase()))];
    const byKey = await this.deps.workItems.findByKeys(this.workspaceId, wantedKeys);
    const items = [...new Map([...byKey.values()].map((item) => [item.id, item])).values()];
    const [first] = items;
    if (!first) throw new Refusal(`There is no item ${wantedKeys.join(", ")}. find_items searches by words.`);
    if (items.some(({ projectId }) => projectId !== first.projectId)) {
      throw new Refusal("These items are in several projects. Use one call for each project. Nothing was changed.");
    }

    const { changed, unchangedCount, refused } = await this.changer.change({
      workspaceId: this.workspaceId,
      projectId: first.projectId,
      itemIds: items.map(({ id }) => id),
      change: await this.readChange(wanted, first),
      actorUserId: this.userId,
      role: this.role,
      via: this.via,
      byAssistant: true,
      assistantName: this.assistantName,
    });
    // The workflow may have got the state Won't Do just now.
    this.states.clear();

    const missing = wantedKeys.filter((key) => !byKey.has(key));
    const asked = wantedKeys.map((key) => byKey.get(key)?.id);
    const inOrder = [...changed].sort((a, b) => asked.indexOf(a.id) - asked.indexOf(b.id));
    const lines = [
      ...(await Promise.all(
        inOrder.map(async (item) => {
          const had = items.find(({ id }) => id === item.id)?.assigneeUserId;
          const isTaken = had && had !== this.userId && had !== item.assigneeUserId;
          return `Changed ${await this.line(item)}${isTaken ? ` (until now ${await this.nameOf(had)})` : ""}`;
        }),
      )),
      ...(unchangedCount > 0 ? [`Like that already: ${unchangedCount}`] : []),
      ...refused.map(({ reason }) => `Not changed: ${reason}`),
      ...missing.map((key) => `Not changed: there is no item ${key}.`),
    ];
    return {
      text: list(lines, "Nothing to do.") + (await this.finishedAround(inOrder)),
      isError: changed.length + unchangedCount === 0,
    };
  }

  private async readChange(wanted: SharedChange, item: WorkItem): Promise<ItemsChange> {
    const isDrop = wanted.state !== undefined && same(wanted.state.replace("’", "'"), DROPPED_STATE);
    if (wanted.reason && !isDrop) {
      throw new Refusal("A reason goes with Won't Do only. For anything else use add_comment. Nothing was changed.");
    }
    if (isDrop) return { drop: wanted.reason ? { reason: wanted.reason } : {} };
    if (wanted.priority !== undefined) return { priority: wanted.priority };
    if (wanted.due_date !== undefined) return { dueDate: wanted.due_date };
    if (wanted.state === undefined) {
      const { assignee } = wanted;
      return { assigneeUserId: assignee ? await this.findPerson(assignee) : null };
    }
    const states = await this.statesOf(item.workflowId);
    const target = states.find(({ name }) => same(name, wanted.state!));
    if (target) return { targetStateId: target.id };
    throw new Refusal(
      same(wanted.state, IDEA)
        ? "Put items back with the ideas one by one, with move_item."
        : `There is no state "${wanted.state}". The states are ${states.map(({ name }) => name).join(", ")}.`,
    );
  }

  private get changer(): ItemsChanger {
    return new ItemsChanger(this.deps.workItemService, this.deps.workItems, this.deps.workflows);
  }

  async moveItem(key: string, stateName: string, reason?: string): Promise<string> {
    const item = await this.findItem(key);
    if (same(stateName.replace("’", "'"), DROPPED_STATE)) return this.dropItem(item, reason);
    const moved = await this.moveTo(item, stateName);
    if (reason) await this.addComment(key, reason);
    return moved;
  }

  private async dropItem(item: WorkItem, reason: string | undefined): Promise<string> {
    const { category, name } = await this.stateOf(item);
    if (category === "CANCELED") return `Already there: ${await this.line(item)}`;
    if (category === "COMPLETED") throw new Refusal(`${item.key} is in ${name} already.`);
    const dropped = await this.deps.workItemService.dropItem({
      workspaceId: this.workspaceId,
      workItemId: item.id,
      actorUserId: this.userId,
      reason,
      via: this.via,
      byAssistant: true,
      assistantName: this.assistantName,
    });
    // The workflow may have got the state just now.
    this.states.delete(item.workflowId);
    return `Moved ${await this.line(dropped)}${await this.finishedAround([dropped])}`;
  }

  /** Says which epic or feature has nothing left to do in it since these moved. */
  private async finishedAround(moved: readonly WorkItem[]): Promise<string> {
    const isOver = async (item: WorkItem): Promise<boolean> =>
      ["COMPLETED", "CANCELED"].includes((await this.stateOf(item)).category);
    const parentIds = new Set<string>();
    for (const item of moved) {
      if (item.parentId && !item.ideaSince && (await isOver(item))) parentIds.add(item.parentId);
    }

    const lines: string[] = [];
    for (const parent of await this.deps.workItems.findByIds(this.workspaceId, [...parentIds])) {
      if (parent.ideaSince || (await isOver(parent))) continue;
      const inside = (await this.deps.workItems.findChildren(this.workspaceId, parent.id)).filter(
        ({ ideaSince }) => !ideaSince,
      );
      const states = await Promise.all(inside.map((item) => this.stateOf(item)));
      if (states.some(({ category }) => category !== "COMPLETED" && category !== "CANCELED")) continue;
      if (!states.some(({ category }) => category === "COMPLETED")) continue;
      lines.push(
        `\nEverything in ${parent.key} "${parent.title}" is done, but ${parent.key} itself is in ${await this.stateName(parent)}. Ask the person whether it is finished too.`,
      );
    }
    return lines.join("");
  }

  private async moveTo(item: WorkItem, stateName: string): Promise<string> {
    const states = await this.statesOf(item.workflowId);
    const target = states.find(({ name }) => same(name, stateName));
    if (!target && same(stateName, IDEA)) {
      const parked = await this.deps.workItemService.updateWorkItem({
        workspaceId: this.workspaceId,
        workItemId: item.id,
        actorUserId: this.userId,
        isIdea: true,
        via: this.via,
      });
      return `Put with the ideas: ${await this.line(parked)}`;
    }
    if (!target) {
      throw new Refusal(
        `There is no state "${stateName}". The states are ${states.map(({ name }) => name).join(", ")}.`,
      );
    }
    if (target.id === item.workflowStateId && !item.ideaSince) return `Already there: ${await this.line(item)}`;

    // Step by step where the workflow has no direct move, such as from Backlog to Done.
    const { changed, refused } = await this.changer.change({
      workspaceId: this.workspaceId,
      projectId: item.projectId,
      itemIds: [item.id],
      change: { targetStateId: target.id },
      actorUserId: this.userId,
      role: this.role,
      via: this.via,
    });
    if (refused[0]) {
      const next = await this.reachableStates(item);
      throw new Refusal(`${refused[0].reason} The next states are ${next.join(", ") || "none"}.`);
    }
    // Somebody else may have moved it there in the meantime.
    return changed[0]
      ? `Moved ${await this.line(changed[0])}${await this.finishedAround([changed[0]])}`
      : `Already there: ${await this.line(await this.findItem(item.key))}`;
  }

  async moveToProject(key: string, projectName: string): Promise<string> {
    const [item, project] = await Promise.all([this.findItem(key), this.findProject(projectName)]);
    if (item.projectId === project.id) return `Nothing to change: ${await this.line(item)}`;
    const moved = await this.deps.workItemService.moveToProject({
      workspaceId: this.workspaceId,
      workItemId: item.id,
      projectId: project.id,
      actorUserId: this.userId,
      via: this.via,
    });
    return `Moved ${item.key} to ${project.name}. It is now ${await this.line(moved)}`;
  }

  async changeBlocker(key: string, blockerKey: string, isBlocked: boolean): Promise<string> {
    const [item, blocker] = await Promise.all([this.findItem(key), this.findItem(blockerKey)]);
    const updated = await this.deps.workItemService.changeBlocker({
      workspaceId: this.workspaceId,
      workItemId: item.id,
      blockerId: blocker.id,
      isBlocked,
      actorUserId: this.userId,
      via: this.via,
    });
    const isChanged = updated.blockerIds.length !== item.blockerIds.length;
    return `${isChanged ? "Changed" : "Nothing to change:"} ${await this.line(updated)}`;
  }

  async addComment(
    key: string,
    content: string,
    { needsAnswer = false, isAnswer = false }: {
      needsAnswer?: boolean | undefined;
      isAnswer?: boolean | undefined;
    } = {},
  ): Promise<string> {
    const item = await this.findItem(key);
    await this.deps.workItemService.addComment({
      workspaceId: this.workspaceId,
      workItemId: item.id,
      actorUserId: this.userId,
      content: content.trim(),
      byAssistant: true,
      assistantName: this.assistantName,
      needsAnswer,
      isAnswer,
    });
    return `Added the comment to ${item.key}.${needsAnswer ? " It waits for the person on their Overview until somebody answers." : ""}`;
  }

  async releaseVersion(projectName: string, name: string): Promise<string> {
    const project = await this.findProject(projectName);
    const viewer = this.viewerOf(project);
    const outcome = await this.deps.projectReleasesService.add({
      ...viewer,
      name,
      byAssistant: true,
      assistantName: this.assistantName,
    });
    const known = outcome === "no-project" ? null : await this.deps.projectReleasesService.list(viewer);
    if (!known) throw new Refusal(`${project.key} was deleted a moment ago.`);
    const [last] = known.releases;
    if (outcome === "name-taken") {
      throw new Refusal(`${project.key} has a release "${name.trim()}" already. The last one is "${last?.name}".`);
    }
    if (outcome === "nothing-new") {
      throw new Refusal(
        `Nothing in ${project.key} was finished ${last ? `since "${last.name}"` : "yet"}. Move what is done to Done first.`,
      );
    }
    const made = known.releases.find((release) => release.name === name.trim()) ?? last!;
    return `Released ${project.name} ${made.name} with ${itemCount(made.items.length)}:\n${list(
      made.items.map(({ key, title }) => `${key} "${title}"`),
      "",
    )}`;
  }

  private viewerOf(project: Project) {
    return {
      workspaceId: this.workspaceId,
      projectId: project.id,
      userId: this.userId,
      role: this.role,
    };
  }

  async leaveNote(projectName: string, content: string): Promise<string> {
    const project = await this.findProject(projectName);
    const isLeft = await this.deps.projectStandingService.leaveNote({
      workspaceId: this.workspaceId,
      projectId: project.id,
      actorUserId: this.userId,
      content,
      byAssistant: true,
      assistantName: this.assistantName,
    });
    if (!isLeft) throw new Refusal(`${project.key} was deleted a moment ago.`);
    return `Left the note on ${project.key}. It is the first thing the next reader sees. Does anything in it wait for the person to answer or decide? Then ask that as well, in a comment with needs_answer on its item, unless it waits there already: a note is not on their Overview.`;
  }

  async proposeDecision({ items = [], project, ...text }: NewDecision): Promise<string> {
    // Everything is looked up first, so that a wrong key does not leave half behind.
    const projectId = project ? (await this.findProject(project)).id : null;
    const explained = await Promise.all(items.map((key) => this.findItem(key)));
    const elsewhere = explained.find((item) => projectId && item.projectId !== projectId);
    if (elsewhere) {
      throw new Refusal(
        `${elsewhere.key} is in another project. Leave the project out for a decision about several.`,
      );
    }

    const { architectureService } = this.deps;
    const decision = await architectureService.createAdr({
      workspaceId: this.workspaceId,
      actorUserId: this.userId,
      projectId,
      ...text,
      byAssistant: true,
      assistantName: this.assistantName,
    });
    for (const { id } of new Map(explained.map((item) => [item.id, item])).values()) {
      await architectureService.linkAdrToWorkItem(this.workspaceId, decision.id, id, this.userId);
    }
    return `Proposed "${decision.title}". An owner or admin accepts or rejects it in DevForge, on the Decisions screen.`;
  }

  // ----------------------------------------------------------- finding by name

  private async findProject(name: string): Promise<Project> {
    const projects = await this.deps.projects.findAllByWorkspaceId(this.workspaceId);
    const byKey = projects.find(({ key }) => same(key, name));
    if (byKey) return byKey;

    const named = projects.filter((project) => same(project.name, name));
    if (named.length === 1) return named[0]!;
    const all = projects.map((project) => `${project.key} (${project.name})`).join(", ");
    throw new Refusal(
      named.length > 1
        ? `Several projects are called "${name}". Use the key: ${named.map(({ key }) => key).join(", ")}.`
        : `There is no project "${name}". ${all ? `There are ${all}.` : "create_project makes one."}`,
    );
  }

  private async findItem(key: string): Promise<WorkItem> {
    const wanted = key.trim().toUpperCase();
    const item = (await this.deps.workItems.findByKeys(this.workspaceId, [wanted])).get(wanted);
    if (!item) {
      throw new Refusal(`There is no item ${wanted}. find_items searches by words.`);
    }
    return item;
  }

  /** "me", an email address, a full name, or part of a name only one person has. */
  private async findPerson(name: string): Promise<string> {
    if (same(name, "me")) return this.userId;

    const members = await this.listMembers();
    const exact = members.filter(
      ({ user }) => same(user.displayName, name) || same(user.email, name),
    );
    const found =
      exact.length > 0
        ? exact
        : members.filter(({ user }) =>
            user.displayName.toLowerCase().includes(name.trim().toLowerCase()),
          );
    if (found.length === 1) return found[0]!.userId;

    throw new Refusal(
      found.length > 1
        ? `Several people match "${name}". Use the email address: ${found.map(({ user }) => `${user.displayName} <${user.email}>`).join(", ")}.`
        : `Nobody here is called "${name}". The members are ${members.map(({ user }) => user.displayName).join(", ")}. New people need an invitation, in DevForge.`,
    );
  }

  private listMembers(): Promise<WorkspaceMemberWithUser[]> {
    this.members ??= this.deps.workspaceService.listWorkspaceMembers(
      this.workspaceId,
      this.userId,
    );
    return this.members;
  }

  private async nameOf(userId: string): Promise<string> {
    const member = (await this.listMembers()).find((one) => one.userId === userId);
    return member?.user.displayName ?? "someone who left";
  }

  private statesOf(workflowId: string): Promise<WorkflowState[]> {
    let states = this.states.get(workflowId);
    if (!states) {
      states = this.deps.workflows.findStatesByWorkflow(workflowId);
      this.states.set(workflowId, states);
    }
    return states;
  }

  private async stateOf(item: WorkItem): Promise<WorkflowState> {
    const states = await this.statesOf(item.workflowId);
    const state = states.find(({ id }) => id === item.workflowStateId);
    if (!state) throw new Error(`Item ${item.id} is in a state its workflow does not have.`);
    return state;
  }

  /** What to call the state: an idea waits in the first one, but is not work yet. */
  private async stateName(item: WorkItem): Promise<string> {
    return item.ideaSince ? IDEA : (await this.stateOf(item)).name;
  }

  private async openBlockersOf(item: WorkItem): Promise<WorkItem[]> {
    if (item.blockerIds.length === 0) return [];
    const blockers = await this.deps.workItems.findByIds(this.workspaceId, item.blockerIds);
    const states = await Promise.all([item, ...blockers].map((one) => this.stateOf(one)));
    return openBlockers(
      item,
      new Map(blockers.map((blocker) => [blocker.id, blocker])),
      new Map(states.map((state) => [state.id, state])),
    );
  }

  private async reachableStates(item: WorkItem): Promise<string[]> {
    const [states, transitions] = await Promise.all([
      this.statesOf(item.workflowId),
      this.deps.workflows.findTransitionsByWorkflow(item.workflowId),
    ]);
    const next = new Set(
      transitions
        .filter(
          ({ fromStateId, requiredRole }) =>
            fromStateId === item.workflowStateId &&
            (!requiredRole || hasMinimumRole(this.role, requiredRole)),
        )
        .map(({ toStateId }) => toStateId),
    );
    // Moving an idea to the state it waits in makes it real work.
    if (item.ideaSince) next.add(item.workflowStateId);
    const { category } = await this.stateOf(item);
    return [
      ...states
        .filter((state) => next.has(state.id) && state.category !== "CANCELED")
        .map(({ name }) => name),
      // There whether or not the workflow has it yet.
      ...(category === "COMPLETED" || category === "CANCELED" ? [] : [DROPPED_STATE]),
    ];
  }

  /** CR-42 BUG "Fix the coupon" | In Progress | HIGH | 3 points | Priya */
  private async line(item: WorkItem): Promise<string> {
    const [name, blockers] = await Promise.all([this.stateName(item), this.openBlockersOf(item)]);
    return [
      `${item.key} ${item.type} "${item.title}"`,
      name,
      ...(item.nextSince ? ["do next"] : []),
      item.priority,
      ...(item.storyPoints === null ? [] : [`${item.storyPoints} points`]),
      ...(item.dueDate ? [`due ${item.dueDate}`] : []),
      ...(blockers.length > 0 ? [`blocked by ${blockers.map(({ key }) => key).join(", ")}`] : []),
      item.assigneeUserId ? await this.nameOf(item.assigneeUserId) : "unassigned",
    ].join(" | ");
  }
}
