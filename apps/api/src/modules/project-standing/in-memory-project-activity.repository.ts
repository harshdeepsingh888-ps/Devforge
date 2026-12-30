import type { CommitRepository } from "../git/repositories/commit.repository.js";
import type { GitLinkRepository } from "../git/repositories/git-link.repository.js";
import type { CommentRepository } from "../work-management/repositories/comment.repository.js";
import type { WorkItemHistoryRepository } from "../work-management/repositories/work-item-history.repository.js";
import type { WorkItemRepository } from "../work-management/repositories/work-item.repository.js";
import {
  RECENT_LIMIT,
  type ActivityCommit,
  type ProjectActivity,
  type ProjectActivityRepository,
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

  async read(
    workspaceId: string,
    projectId: string,
    itemIds: readonly string[],
  ): Promise<ProjectActivity> {
    const { workItems, comments, history, commits, gitLinks } = this.sources;
    const items = await workItems.findByWorkspace(workspaceId, projectId);
    const ofAll = async <T>(read: (itemId: string) => Promise<T[]>): Promise<T[]> =>
      (await Promise.all(items.map(({ id }) => read(id)))).flat();

    const notes = (await ofAll((id) => comments.findByWorkItem(workspaceId, id)))
      .map(({ workItemId, authorUserId, content, byAssistant, createdAt }) => ({
        workItemId,
        authorUserId,
        content,
        byAssistant,
        createdAt,
      }))
      .sort((a, b) => newestFirst(a.createdAt, b.createdAt));
    const changes = (await ofAll((id) => history.findByWorkItem(workspaceId, id)))
      .map(({ workItemId, action, createdAt }) => ({ workItemId, action, createdAt }))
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

    const asked = new Set(itemIds);
    return {
      recentNotes: notes.slice(0, RECENT_LIMIT),
      recentCommits: linked.slice(0, RECENT_LIMIT),
      lastNotes: firstOfEach(
        notes.filter(({ workItemId }) => asked.has(workItemId)),
        ({ workItemId }) => workItemId,
      ),
      lastCommits: itemIds.flatMap((workItemId) => {
        const commit = linked.find(({ workItemIds }) => workItemIds.includes(workItemId));
        return commit ? [{ workItemId, commit }] : [];
      }),
      lastChanges: firstOfEach(
        changes.filter(({ workItemId }) => asked.has(workItemId)),
        ({ workItemId, action }) => `${workItemId} ${action}`,
      ),
      lastChangeAt: changes[0]?.createdAt ?? null,
    };
  }
}
