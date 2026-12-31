import { DuplicateRepositoryError } from "../../git.errors.js";
import type { Repository } from "../../git.types.js";
import {
  MAX_LISTED_REPOSITORIES,
  type RepositoryRepository,
} from "../repository.repository.js";

export class InMemoryRepositoryRepository implements RepositoryRepository {
  private repositories = new Map<string, Repository>();

  async create(repository: Repository): Promise<Repository> {
    for (const other of this.repositories.values()) {
      if (
        other.workspaceId === repository.workspaceId &&
        other.externalId === repository.externalId
      ) {
        throw new DuplicateRepositoryError();
      }
    }
    this.repositories.set(repository.id, { ...repository });
    return { ...repository };
  }

  async findById(workspaceId: string, id: string): Promise<Repository | null> {
    const repo = this.repositories.get(id);
    if (!repo || repo.workspaceId !== workspaceId) {
      return null;
    }
    return { ...repo };
  }

  async findByIdInAnyWorkspace(id: string): Promise<Repository | null> {
    const repo = this.repositories.get(id);
    return repo ? { ...repo } : null;
  }

  async findByWorkspace(workspaceId: string): Promise<Repository[]> {
    return Array.from(this.repositories.values())
      .filter((r) => r.workspaceId === workspaceId)
      .reverse()
      .slice(0, MAX_LISTED_REPOSITORIES)
      .map((r) => ({ ...r }));
  }

  async findReachedInAnyWorkspace(limit: number): Promise<Repository[]> {
    return Array.from(this.repositories.values())
      .filter((r) => r.lastDeliveryAt !== null && r.externalId.includes("/"))
      .sort((a, b) => b.lastDeliveryAt!.localeCompare(a.lastDeliveryAt!))
      .slice(0, limit)
      .map((r) => ({ ...r }));
  }

  async setMovesItems(
    workspaceId: string,
    id: string,
    on: { since: Date; asUserId: string } | null,
  ): Promise<boolean> {
    const repo = await this.findById(workspaceId, id);
    if (!repo) return false;
    this.repositories.set(id, {
      ...repo,
      movesItemsSince: on?.since.toISOString() ?? null,
      movesItemsAsUserId: on?.asUserId ?? null,
    });
    return true;
  }

  async setProject(workspaceId: string, id: string, projectId: string | null): Promise<boolean> {
    const repo = await this.findById(workspaceId, id);
    if (!repo) return false;
    this.repositories.set(id, { ...repo, projectId });
    return true;
  }

  async recordDelivery(id: string, at: Date): Promise<void> {
    const repo = this.repositories.get(id);
    if (repo) {
      this.repositories.set(id, { ...repo, lastDeliveryAt: at.toISOString() });
    }
  }

  /** This store knows no commits; GitService checks for them first. */
  async deleteWithoutCommits(
    workspaceId: string,
    id: string,
  ): Promise<boolean> {
    return (
      this.repositories.get(id)?.workspaceId === workspaceId &&
      this.repositories.delete(id)
    );
  }
}
