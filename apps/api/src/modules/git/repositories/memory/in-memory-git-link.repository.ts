import { DuplicateCommitLinkError } from "../../git.errors.js";
import type { CommitAdrLink, CommitWorkItemLink } from "../../git.types.js";
import type { GitLinkRepository } from "../git-link.repository.js";

export class InMemoryGitLinkRepository implements GitLinkRepository {
  private workItemLinks: CommitWorkItemLink[] = [];
  private adrLinks: CommitAdrLink[] = [];
  private readonly handledCloses = new Set<string>();

  async linkCommitToWorkItem(
    commitId: string,
    workItemId: string,
    workspaceId: string,
  ): Promise<CommitWorkItemLink> {
    const exists = this.workItemLinks.some(
      (l) =>
        l.commitId === commitId &&
        l.workItemId === workItemId &&
        l.workspaceId === workspaceId,
    );
    if (exists) {
      throw new DuplicateCommitLinkError(
        "Commit is already linked to this WorkItem.",
      );
    }
    const link: CommitWorkItemLink = {
      commitId,
      workItemId,
      workspaceId,
      createdAt: new Date().toISOString(),
    };
    this.workItemLinks.push(link);
    return { ...link };
  }

  async linkCommitsToWorkItems(links: CommitWorkItemLink[]): Promise<number> {
    let created = 0;
    for (const link of links) {
      try {
        await this.linkCommitToWorkItem(
          link.commitId,
          link.workItemId,
          link.workspaceId,
        );
        created += 1;
      } catch (error) {
        if (!(error instanceof DuplicateCommitLinkError)) throw error;
      }
    }
    return created;
  }

  async claimClose(commitId: string, workItemId: string): Promise<boolean> {
    const key = `${commitId} ${workItemId}`;
    if (this.handledCloses.has(key)) return false;
    this.handledCloses.add(key);
    return true;
  }

  async linkCommitToAdr(
    commitId: string,
    adrId: string,
    workspaceId: string,
  ): Promise<CommitAdrLink> {
    const exists = this.adrLinks.some(
      (l) =>
        l.commitId === commitId &&
        l.adrId === adrId &&
        l.workspaceId === workspaceId,
    );
    if (exists) {
      throw new DuplicateCommitLinkError(
        "Commit is already linked to this Architecture Decision Record.",
      );
    }
    const link: CommitAdrLink = {
      commitId,
      adrId,
      workspaceId,
      createdAt: new Date().toISOString(),
    };
    this.adrLinks.push(link);
    return { ...link };
  }

  async getWorkItemsForCommit(
    commitId: string,
    workspaceId: string,
  ): Promise<CommitWorkItemLink[]> {
    return this.workItemLinks
      .filter((l) => l.commitId === commitId && l.workspaceId === workspaceId)
      .map((l) => ({ ...l }));
  }

  async getCommitsForWorkItem(
    workItemId: string,
    workspaceId: string,
  ): Promise<CommitWorkItemLink[]> {
    return this.workItemLinks
      .filter((l) => l.workItemId === workItemId && l.workspaceId === workspaceId)
      .map((l) => ({ ...l }));
  }

  async getAdrsForCommit(
    commitId: string,
    workspaceId: string,
  ): Promise<CommitAdrLink[]> {
    return this.adrLinks
      .filter((l) => l.commitId === commitId && l.workspaceId === workspaceId)
      .map((l) => ({ ...l }));
  }
}
