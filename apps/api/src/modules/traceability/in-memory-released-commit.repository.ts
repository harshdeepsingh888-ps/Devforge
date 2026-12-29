import type { CommitRepository } from "../git/repositories/commit.repository.js";
import type { GitLinkRepository } from "../git/repositories/git-link.repository.js";
import type { WorkItemRepository } from "../work-management/repositories/work-item.repository.js";
import type { ReleasedCommit, ReleasedCommitRepository } from "./release.js";

export class InMemoryReleasedCommitRepository implements ReleasedCommitRepository {
  constructor(
    private readonly commits: CommitRepository,
    private readonly gitLinks: GitLinkRepository,
    private readonly workItems: WorkItemRepository,
  ) {}

  async findByIds(
    workspaceId: string,
    commitIds: string[],
  ): Promise<ReleasedCommit[]> {
    const found = await Promise.all(
      commitIds.map((id) => this.commits.findById(workspaceId, id)),
    );

    return Promise.all(
      found
        .filter((commit) => commit !== null)
        .map(async (commit) => {
          const links = await this.gitLinks.getWorkItemsForCommit(
            commit.id,
            workspaceId,
          );
          const items = await Promise.all(
            links.map((link) => this.workItems.findById(workspaceId, link.workItemId)),
          );

          return {
            id: commit.id,
            sha: commit.externalId,
            message: commit.message,
            authorName: commit.authorName,
            url: commit.url,
            workItems: items
              .filter((item) => item !== null)
              .map(({ id, projectId, title }) => ({ id, projectId, title })),
          };
        }),
    );
  }
}
