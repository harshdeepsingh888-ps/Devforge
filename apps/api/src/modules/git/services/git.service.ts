import { randomUUID } from "node:crypto";
import type { ArchitectureDecisionRepository } from "../../architecture/repositories/architecture.repository.js";
import type { WorkItemRepository } from "../../work-management/repositories/work-item.repository.js";
import {
  CommitNotFoundError,
  DuplicateCommitError,
  GitTenantMismatchError,
  RepositoryInUseError,
  RepositoryNotFoundError,
} from "../git.errors.js";
import type {
  Commit,
  CommitAdrLink,
  CommitTrace,
  CommitWorkItemLink,
  CreateRepositoryInput,
  IngestCommitInput,
  PushedCommit,
  Repository,
  RepositorySummary,
} from "../git.types.js";
import type { CommitRepository } from "../repositories/commit.repository.js";
import type { GitLinkRepository } from "../repositories/git-link.repository.js";
import type { RepositoryRepository } from "../repositories/repository.repository.js";
import {
  findGeneratedIds,
  findWorkItemKeys,
} from "../work-item-references.js";

export class GitService {
  constructor(
    private readonly repositoryRepository: RepositoryRepository,
    private readonly commitRepository: CommitRepository,
    private readonly gitLinkRepository: GitLinkRepository,
    private readonly workItemRepository?: WorkItemRepository,
    private readonly adrRepository?: ArchitectureDecisionRepository,
  ) {}

  async createRepository(input: CreateRepositoryInput): Promise<Repository> {
    const repository: Repository = {
      id: randomUUID(),
      workspaceId: input.workspaceId,
      name: input.name,
      provider: input.provider || "GITHUB",
      // GitHub ignores case in "owner/name", so two spellings are one repository.
      externalId: input.externalId.trim().toLowerCase(),
      url: input.url,
      lastDeliveryAt: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    return this.repositoryRepository.create(repository);
  }

  async findRepositoryById(
    workspaceId: string,
    id: string,
  ): Promise<Repository | null> {
    return this.repositoryRepository.findById(workspaceId, id);
  }

  /** Only for a webhook delivery whose signature has been verified. */
  async findRepositoryForWebhook(id: string): Promise<Repository | null> {
    return this.repositoryRepository.findByIdInAnyWorkspace(id);
  }

  async listRepositories(workspaceId: string): Promise<RepositorySummary[]> {
    const [repositories, commitCounts] = await Promise.all([
      this.repositoryRepository.findByWorkspace(workspaceId),
      this.commitRepository.countByRepository(workspaceId),
    ]);
    return repositories.map((repository) => ({
      ...repository,
      commitCount: commitCounts.get(repository.id) ?? 0,
    }));
  }

  /** GitHub reached the webhook, with a push or with the ping it starts with. */
  async recordDelivery(repositoryId: string): Promise<void> {
    await this.repositoryRepository.recordDelivery(repositoryId, new Date());
  }

  /** Undoes a connection nothing came through yet, such as a mistyped name. */
  async removeRepository(workspaceId: string, id: string): Promise<void> {
    if (!(await this.repositoryRepository.findById(workspaceId, id))) {
      throw new RepositoryNotFoundError();
    }
    const commitCounts =
      await this.commitRepository.countByRepository(workspaceId);
    if (
      commitCounts.has(id) ||
      !(await this.repositoryRepository.deleteWithoutCommits(workspaceId, id))
    ) {
      throw new RepositoryInUseError();
    }
  }

  async ingestCommit(input: IngestCommitInput): Promise<Commit> {
    const repo = await this.repositoryRepository.findById(
      input.workspaceId,
      input.repositoryId,
    );
    if (!repo) {
      throw new RepositoryNotFoundError();
    }

    if (repo.workspaceId !== input.workspaceId) {
      throw new GitTenantMismatchError(
        "Repository does not belong to the target workspace tenant.",
      );
    }

    const existing = await this.commitRepository.findByExternalId(
      input.repositoryId,
      input.externalId,
    );
    if (existing) {
      throw new DuplicateCommitError();
    }

    const commit: Commit = {
      id: randomUUID(),
      workspaceId: input.workspaceId,
      repositoryId: input.repositoryId,
      externalId: input.externalId,
      message: input.message,
      authorName: input.authorName,
      authorEmail: input.authorEmail,
      committedAt: input.committedAt,
      url: input.url,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const savedCommit = await this.commitRepository.create(commit);

    await this.linkByKeys(savedCommit.workspaceId, [savedCommit]);
    await this.linkByIds(savedCommit);

    return savedCommit;
  }

  async linkCommitToWorkItem(
    commitId: string,
    workItemId: string,
    workspaceId: string,
  ): Promise<CommitWorkItemLink> {
    const commit = await this.commitRepository.findById(workspaceId, commitId);
    if (!commit) {
      throw new CommitNotFoundError();
    }

    if (this.workItemRepository) {
      const workItem = await this.workItemRepository.findById(
        workspaceId,
        workItemId,
      );
      if (!workItem) {
        throw new GitTenantMismatchError(
          "WorkItem not found or belongs to another workspace tenant.",
        );
      }
    }

    return this.gitLinkRepository.linkCommitToWorkItem(
      commitId,
      workItemId,
      workspaceId,
    );
  }

  async linkCommitToAdr(
    commitId: string,
    adrId: string,
    workspaceId: string,
  ): Promise<CommitAdrLink> {
    const commit = await this.commitRepository.findById(workspaceId, commitId);
    if (!commit) {
      throw new CommitNotFoundError();
    }

    if (this.adrRepository) {
      const adr = await this.adrRepository.findById(workspaceId, adrId);
      if (!adr) {
        throw new GitTenantMismatchError(
          "Architecture Decision Record not found or belongs to another workspace tenant.",
        );
      }
    }

    return this.gitLinkRepository.linkCommitToAdr(
      commitId,
      adrId,
      workspaceId,
    );
  }

  async getCommitTrace(
    commitId: string,
    workspaceId: string,
  ): Promise<CommitTrace> {
    const commit = await this.commitRepository.findById(workspaceId, commitId);
    if (!commit) {
      throw new CommitNotFoundError();
    }

    const workItemLinks = await this.gitLinkRepository.getWorkItemsForCommit(
      commitId,
      workspaceId,
    );
    const adrLinks = await this.gitLinkRepository.getAdrsForCommit(
      commitId,
      workspaceId,
    );

    const workItems = [];
    if (this.workItemRepository) {
      for (const link of workItemLinks) {
        const item = await this.workItemRepository.findById(
          workspaceId,
          link.workItemId,
        );
        if (item) {
          workItems.push({
            id: item.id,
            key: item.key,
            title: item.title,
            type: item.type,
            priority: item.priority,
          });
        }
      }
    }

    const adrs = [];
    if (this.adrRepository) {
      for (const link of adrLinks) {
        const adr = await this.adrRepository.findById(workspaceId, link.adrId);
        if (adr) {
          adrs.push({
            id: adr.id,
            title: adr.title,
            status: adr.status,
          });
        }
      }
    }

    return {
      commit,
      workItems,
      adrs,
    };
  }

  /**
   * Records the commits of a push and links them to the items they name. Safe to
   * repeat: GitHub can deliver the same push again, and a commit comes back when
   * its branch is merged. The number of queries does not grow with the push.
   */
  async recordPush(
    repository: Repository,
    pushed: PushedCommit[],
  ): Promise<{ commits: number; newLinks: number }> {
    if (pushed.length === 0) return { commits: 0, newLinks: 0 };

    const now = new Date().toISOString();
    const commits = await this.commitRepository.createMissing(
      repository.id,
      pushed.map((commit) => ({
        ...commit,
        id: randomUUID(),
        workspaceId: repository.workspaceId,
        repositoryId: repository.id,
        createdAt: now,
        updatedAt: now,
      })),
    );

    return {
      commits: commits.length,
      newLinks: await this.linkByKeys(repository.workspaceId, commits),
    };
  }

  /** Links commits to the items whose keys ("CR-42") their messages mention. */
  private async linkByKeys(
    workspaceId: string,
    commits: Commit[],
  ): Promise<number> {
    if (!this.workItemRepository) return 0;

    const mentions = commits.map((commit) => ({
      commitId: commit.id,
      keys: findWorkItemKeys(commit.message),
    }));
    const keys = [...new Set(mentions.flatMap((mention) => mention.keys))];
    if (keys.length === 0) return 0;

    const items = await this.workItemRepository.findByKeys(workspaceId, keys);
    const idByKey = new Map(items.map((item) => [item.key, item.id]));

    const links = mentions.flatMap(({ commitId, keys: mentioned }) =>
      mentioned.flatMap((key) => {
        const workItemId = idByKey.get(key);
        return workItemId ? [{ commitId, workItemId, workspaceId }] : [];
      }),
    );

    return links.length === 0
      ? 0
      : this.gitLinkRepository.linkCommitsToWorkItems(links);
  }

  /** Links one commit to the items and decisions whose ids its message mentions. */
  private async linkByIds(commit: Commit): Promise<void> {
    const { workspaceId } = commit;

    for (const id of findGeneratedIds(commit.message)) {
      if (await this.workItemRepository?.findById(workspaceId, id)) {
        await this.gitLinkRepository.linkCommitsToWorkItems([
          { commitId: commit.id, workItemId: id, workspaceId },
        ]);
      } else if (await this.adrRepository?.findById(workspaceId, id)) {
        // The commit is new and each id comes up once, so there is no link yet.
        await this.gitLinkRepository.linkCommitToAdr(
          commit.id,
          id,
          workspaceId,
        );
      }
    }
  }
}
