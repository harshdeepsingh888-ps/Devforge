import type { CommitRepository } from "../git/repositories/commit.repository.js";
import type { GitLinkRepository } from "../git/repositories/git-link.repository.js";
import type { CommentRepository } from "../work-management/repositories/comment.repository.js";
import type { WorkItemHistoryRepository } from "../work-management/repositories/work-item-history.repository.js";
import type { WorkItemRepository } from "../work-management/repositories/work-item.repository.js";
import type {
  ActivityCommit,
  LooseCommits,
  ProjectActivity,
  ProjectActivityRepository,
  ProjectTimeline,
  TimelineWindow,
} from "./project-activity.js";

export interface ProjectActivitySources {
  workItems: WorkItemRepository;
  comments: CommentRepository;
  history: WorkItemHistoryRepository;
  commits: CommitRepository;
  gitLinks: GitLinkRepository;
}

const newestFirst = (a: string, b: string): number => Date.parse(b) - Date.parse(a);

const firstOfEach = <T>(entries: readonly T[], keyOf: (entry: T) => string): T[] => [
  ...new Map([...entries].reverse().map((entry) => [keyOf(entry), entry])).values(),
];

export class InMemoryProjectActivityRepository implements ProjectActivityRepository {
  constructor(private readonly sources: ProjectActivitySources) {}

  /** Everything of the project, newest first. */
  private async readAll(workspaceId: string, projectId: string): Promise<ProjectTimeline> {
    const { workItems, comments, history, commits, gitLinks } = this.sources;
    const items = await workItems.findByWorkspace(workspaceId, projectId);
    const ofAll = async <T>(read: (itemId: string) => Promise<T[]>): Promise<T[]> =>
      (await Promise.all(items.map(({ id }) => read(id)))).flat();

    const notes = (await ofAll((id) => comments.findByWorkItem(workspaceId, id)))
      .map(({ workItemId, authorUserId, content, byAssistant, assistantName, createdAt }) => ({
        workItemId,
        authorUserId,
        content,
        byAssistant,
        assistantName,
        createdAt,
      }))
      .sort((a, b) => newestFirst(a.createdAt, b.createdAt));
    const changes = (await ofAll((id) => history.findByWorkItem(workspaceId, id)))
      .sort((a, b) => newestFirst(a.createdAt, b.createdAt));

    const links = await ofAll((id) => gitLinks.getCommitsForWorkItem(id, workspaceId));
    const linked: ActivityCommit[] = [];
    for (const commitId of new Set(links.map((link) => link.commitId))) {
      const commit = await commits.findById(workspaceId, commitId);
      if (!commit) continue;
      linked.push({
        id: commit.id,
        sha: commit.externalId,
        message: commit.message,
        authorName: commit.authorName,
        committedAt: commit.committedAt,
        url: commit.url,
        workItemIds: links
          .filter((link) => link.commitId === commitId)
          .map(({ workItemId }) => workItemId),
      });
    }
    linked.sort((a, b) => newestFirst(a.committedAt, b.committedAt));
    return { notes, commits: linked, changes };
  }

  /** These stores do not tell which project a repository belongs to. */
  async readLooseCommits(): Promise<LooseCommits> {
    return { commits: [], count: 0, mayMiss: false };
  }

  async readTimeline(
    workspaceId: string,
    projectId: string,
    { limit, since }: TimelineWindow,
  ): Promise<ProjectTimeline> {
    const { notes, commits, changes } = await this.readAll(workspaceId, projectId);
    const isInside = (at: string): boolean => !since || Date.parse(at) >= since.getTime();
    return {
      notes: notes.filter(({ createdAt }) => isInside(createdAt)).slice(0, limit),
      commits: commits.filter(({ committedAt }) => isInside(committedAt)).slice(0, limit),
      changes: changes
        .filter(({ action, createdAt }) => action !== "COMMENTED" && isInside(createdAt))
        .slice(0, limit),
    };
  }

  async read(
    workspaceId: string,
    projectId: string,
    itemIds: readonly string[],
  ): Promise<ProjectActivity> {
    const { notes, commits, changes } = await this.readAll(workspaceId, projectId);
    const asked = new Set(itemIds);
    return {
      lastNotes: firstOfEach(
        notes.filter(({ workItemId }) => asked.has(workItemId)),
        ({ workItemId }) => workItemId,
      ),
      lastCommits: itemIds.flatMap((workItemId) => {
        const commit = commits.find(({ workItemIds }) => workItemIds.includes(workItemId));
        return commit ? [{ workItemId, commit }] : [];
      }),
      lastChanges: firstOfEach(
        changes.filter(({ workItemId }) => asked.has(workItemId)),
        ({ workItemId, action }) => `${workItemId} ${action}`,
      ).map(({ workItemId, action, createdAt }) => ({ workItemId, action, createdAt })),
      lastChangeAt: changes[0]?.createdAt ?? null,
      lastCommitAt: commits[0]?.committedAt ?? null,
    };
  }
}
