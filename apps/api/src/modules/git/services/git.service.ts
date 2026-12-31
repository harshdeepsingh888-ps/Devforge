import { randomUUID } from "node:crypto";
import type { ArchitectureDecisionRepository } from "../../architecture/repositories/architecture.repository.js";
import type { ProjectRepository } from "../../projects/project.repository.js";
import type { WorkItemRepository } from "../../work-management/repositories/work-item.repository.js";
import {
  CommitNotFoundError,
  DuplicateCommitError,
  GithubUnavailableError,
  GitTenantMismatchError,
  RepositoryInUseError,
  RepositoryNotFoundError,
  RepositoryProjectNotFoundError,
  RepositoryNotReachedError,
} from "../git.errors.js";
import type {
  Commit,
  CommitAdrLink,
  CommitTrace,
  CommitWorkItemLink,
  CreateRepositoryInput,
  IngestCommitInput,
  PushedCommit,
  ReportedPullRequest,
  Repository,
  RepositorySummary,
} from "../git.types.js";
import type { CommitSource } from "../github/commit-source.js";
import type { CommitItemMover, Mention } from "./commit-item-mover.js";
import type { CommitRepository } from "../repositories/commit.repository.js";
import type { GitLinkRepository } from "../repositories/git-link.repository.js";
import type { PullRequestRepository } from "../repositories/pull-request.repository.js";
import type { RepositoryRepository } from "../repositories/repository.repository.js";
import {
  findClosedItemKeys,
  findGeneratedIds,
  findPullRequestItemKeys,
  findWorkItemKeys,
} from "../work-item-references.js";

/** Pages of 100 commits one catch-up reads at most. */
const MAX_CATCH_UP_PAGES = 3;
/**
 * Repositories the server catches up with when it starts. Each takes two requests or
 * more, of the 60 an hour GitHub allows.
 */
const MAX_REPOSITORIES_AT_START = 15;
/** One workspace must not use up what GitHub allows this server for all. */
const MAX_CHECKS_PER_HOUR = 8;
const HOUR_MS = 60 * 60 * 1000;

/** What asking GitHub brought that was not known here. */
export interface CaughtUp {
  newCommits: number;
  /** New or changed ones that name an item. The others show nowhere. */
  pullRequests: number;
}

export class GitService {
  private readonly checks = new Map<string, number[]>();

  constructor(
    private readonly repositoryRepository: RepositoryRepository,
    private readonly commitRepository: CommitRepository,
    private readonly gitLinkRepository: GitLinkRepository,
    private readonly workItemRepository?: WorkItemRepository,
    private readonly adrRepository?: ArchitectureDecisionRepository,
    private readonly commitSource?: CommitSource,
    private readonly itemMover?: CommitItemMover,
    private readonly projectRepository?: Pick<ProjectRepository, "findById">,
    private readonly pullRequestRepository?: PullRequestRepository,
  ) {}

  async createRepository(input: CreateRepositoryInput): Promise<Repository> {
    const projectId = input.projectId ?? null;
    await this.assertProject(input.workspaceId, projectId);
    const repository: Repository = {
      id: randomUUID(),
      workspaceId: input.workspaceId,
      name: input.name,
      provider: input.provider || "GITHUB",
      // GitHub ignores case in "owner/name", so two spellings are one repository.
      externalId: input.externalId.trim().toLowerCase(),
      url: input.url,
      projectId,
      lastDeliveryAt: null,
      movesItemsSince: null,
      movesItemsAsUserId: null,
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
    return Promise.all(
      repositories.map(async (repository) => ({
        ...repository,
        commitCount: commitCounts.get(repository.id) ?? 0,
        movesItems: (await this.itemMover?.isOn(repository)) ?? false,
      })),
    );
  }

  /** Items move in the name of the person who switches it on. */
  async setMovesItems(
    workspaceId: string,
    id: string,
    asUserId: string | null,
  ): Promise<void> {
    const isSet = await this.repositoryRepository.setMovesItems(
      workspaceId,
      id,
      asUserId ? { since: new Date(), asUserId } : null,
    );
    if (!isSet) throw new RepositoryNotFoundError();
  }

  /** Its commits then count as work on that project, also those that name no item. */
  async setProject(workspaceId: string, id: string, projectId: string | null): Promise<void> {
    await this.assertProject(workspaceId, projectId);
    if (!(await this.repositoryRepository.setProject(workspaceId, id, projectId))) {
      throw new RepositoryNotFoundError();
    }
  }

  private async assertProject(workspaceId: string, projectId: string | null): Promise<void> {
    if (projectId && !(await this.projectRepository?.findById(workspaceId, projectId))) {
      throw new RepositoryProjectNotFoundError();
    }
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

    // Links only: whoever sends it here says nothing about the branch it is on.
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
    { isDefaultBranch }: { isDefaultBranch: boolean } = { isDefaultBranch: false },
  ): Promise<{ commits: number; newLinks: number }> {
    const { commits, newLinks } = await this.store(repository, pushed, {
      isDefaultBranch,
      isCatchUp: false,
    });
    return { commits, newLinks };
  }

  /**
   * Keeps a pull request as it is now, on the items it names now. It moves none of
   * them: on a public repository anybody can open one. False when something newer
   * was known already.
   */
  async recordPullRequest(
    repository: Repository,
    reported: ReportedPullRequest,
  ): Promise<boolean> {
    return (await this.savePullRequests(repository, [reported])).news === 1;
  }

  /** Answers how many of them were news, and how many of those show on an item. */
  private async savePullRequests(
    repository: Repository,
    reported: ReportedPullRequest[],
  ): Promise<{ news: number; onItems: number }> {
    if (!this.pullRequestRepository) return { news: 0, onItems: 0 };

    const { workspaceId } = repository;
    const named = reported.map((one) => ({ one, keys: findPullRequestItemKeys(one) }));
    const keys = [...new Set(named.flatMap((pullRequest) => pullRequest.keys))];
    const items =
      keys.length > 0 ? ((await this.workItemRepository?.findByKeys(workspaceId, keys)) ?? []) : [];
    const idByKey = new Map(items.map(({ key, id }) => [key, id]));

    let news = 0;
    let onItems = 0;
    for (const { one, keys: mentioned } of named) {
      const { branch: _branch, body: _body, ...kept } = one;
      const itemIds = mentioned.flatMap((key) => idByKey.get(key) ?? []);
      const isNews = await this.pullRequestRepository.save(
        { ...kept, id: randomUUID(), workspaceId, repositoryId: repository.id },
        itemIds,
      );
      if (isNews) news += 1;
      if (isNews && itemIds.length > 0) onItems += 1;
    }
    return { news, onItems };
  }

  /**
   * Asks GitHub for commits and pull requests whose report never arrived. GitHub waits
   * ten seconds for an answer and does not try again, which is too short when this
   * server was asleep. Covers the commits of the default branch and the pull requests that changed
   * last, both from when the repository was connected.
   */
  async fetchMissedCommits(
    workspaceId: string,
    repositoryId: string,
  ): Promise<CaughtUp> {
    const repository = await this.repositoryRepository.findById(
      workspaceId,
      repositoryId,
    );
    if (!repository) throw new RepositoryNotFoundError();
    // Otherwise a mistyped name would fill up with a stranger's commits, and a
    // repository with commits cannot be removed.
    if (!repository.lastDeliveryAt) throw new RepositoryNotReachedError();
    this.countCheck(workspaceId);

    return this.catchUp(repository);
  }

  /** The same for every connected repository, for when the server starts. */
  async fetchMissedCommitsEverywhere(
    report: (repositoryId: string, result: CaughtUp | Error) => void,
  ): Promise<void> {
    const repositories =
      await this.repositoryRepository.findReachedInAnyWorkspace(
        MAX_REPOSITORIES_AT_START,
      );
    for (const repository of repositories) {
      try {
        report(repository.id, await this.catchUp(repository));
      } catch (error) {
        report(repository.id, error as Error);
        // GitHub is not answering, so the others would fail as well.
        if (error instanceof GithubUnavailableError) return;
      }
    }
  }

  private async catchUp(repository: Repository): Promise<CaughtUp> {
    if (!this.commitSource) throw new GithubUnavailableError();

    let newCommits = 0;
    for (let page = 1; page <= MAX_CATCH_UP_PAGES; page++) {
      const { commits, isLastPage } = await this.commitSource.listCommits(
        repository.externalId,
        new Date(repository.createdAt),
        page,
      );
      const stored = await this.store(repository, commits, {
        isDefaultBranch: true,
        isCatchUp: true,
      });
      newCommits += stored.newCommits;
      // A whole page without anything new: older ones were caught up before.
      if (isLastPage || stored.newCommits === 0) break;
    }

    // Asked for last: this answer is the larger one, and must not keep the commits away.
    const listed = await this.commitSource.listPullRequests(repository.externalId);
    const { onItems } = await this.savePullRequests(
      repository,
      await this.onlyNews(repository, listed),
    );
    return { newCommits, pullRequests: onItems };
  }

  /** Most of a list was reported already, and saving each again would take long. */
  private async onlyNews(
    repository: Repository,
    listed: ReportedPullRequest[],
  ): Promise<ReportedPullRequest[]> {
    const connectedAt = Date.parse(repository.createdAt);
    const recent = listed.filter(({ changedAt }) => Date.parse(changedAt) >= connectedAt);
    const known = await this.pullRequestRepository?.findChangeTimes(
      repository.id,
      recent.map(({ number }) => number),
    );
    return recent.filter(({ number, changedAt }) => {
      const knownAt = known?.get(number);
      return knownAt === undefined || Date.parse(knownAt) < Date.parse(changedAt);
    });
  }

  private countCheck(workspaceId: string): void {
    const now = Date.now();
    const recent = (this.checks.get(workspaceId) ?? []).filter(
      (at) => now - at < HOUR_MS,
    );
    if (recent.length >= MAX_CHECKS_PER_HOUR) {
      throw new GithubUnavailableError(
        "This workspace has checked GitHub many times in the last hour. Try again later.",
      );
    }
    this.checks.set(workspaceId, [...recent, now]);
  }

  private async store(
    repository: Repository,
    pushed: PushedCommit[],
    from: { isDefaultBranch: boolean; isCatchUp: boolean },
  ): Promise<{ commits: number; newCommits: number; newLinks: number }> {
    if (pushed.length === 0) return { commits: 0, newCommits: 0, newLinks: 0 };

    const now = new Date().toISOString();
    const candidates = pushed.map((commit) => ({
      ...commit,
      id: randomUUID(),
      workspaceId: repository.workspaceId,
      repositoryId: repository.id,
      createdAt: now,
      updatedAt: now,
    }));
    const commits = await this.commitRepository.createMissing(
      repository.id,
      candidates,
    );
    // One that was there before kept its own id.
    const candidateIds = new Set<string>(candidates.map(({ id }) => id));
    const newCommitIds = new Set(
      commits.map(({ id }) => id).filter((id) => candidateIds.has(id)),
    );
    const { newLinks, mentions } = await this.linkByKeys(
      repository.workspaceId,
      commits,
    );
    await this.itemMover?.apply(repository, mentions, { ...from, newCommitIds });

    return { commits: commits.length, newCommits: newCommitIds.size, newLinks };
  }

  /** Links commits to the items whose keys ("CR-42") their messages mention. */
  private async linkByKeys(
    workspaceId: string,
    commits: Commit[],
  ): Promise<{ newLinks: number; mentions: Mention[] }> {
    const none = { newLinks: 0, mentions: [] };
    if (!this.workItemRepository) return none;

    const named = commits.map((commit) => ({
      commit,
      keys: findWorkItemKeys(commit.message),
      closed: findClosedItemKeys(commit.message),
    }));
    const keys = [...new Set(named.flatMap((mention) => mention.keys))];
    if (keys.length === 0) return none;

    const items = await this.workItemRepository.findByKeys(workspaceId, keys);
    const itemByKey = new Map(items.map((item) => [item.key, item]));

    const mentions = named.flatMap(({ commit, keys: mentioned, closed }) =>
      mentioned.flatMap((key): Mention[] => {
        const item = itemByKey.get(key);
        return item ? [{ commit, item, closes: closed.includes(key) }] : [];
      }),
    );
    if (mentions.length === 0) return none;

    const newLinks = await this.gitLinkRepository.linkCommitsToWorkItems(
      mentions.map(({ commit, item }) => ({
        commitId: commit.id,
        workItemId: item.id,
        workspaceId,
      })),
    );
    return { newLinks, mentions };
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
