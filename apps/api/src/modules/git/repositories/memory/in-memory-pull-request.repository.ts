import type { PullRequest } from "../../git.types.js";
import type { PullRequestRepository } from "../pull-request.repository.js";

export class InMemoryPullRequestRepository implements PullRequestRepository {
  private readonly stored = new Map<string, { pullRequest: PullRequest; workItemIds: string[] }>();

  async save(pullRequest: PullRequest, workItemIds: string[]): Promise<boolean> {
    const key = `${pullRequest.repositoryId} ${pullRequest.number}`;
    const before = this.stored.get(key)?.pullRequest;
    if (before && Date.parse(before.changedAt) > Date.parse(pullRequest.changedAt)) return false;

    this.stored.set(key, {
      pullRequest: { ...pullRequest, id: before?.id ?? pullRequest.id },
      workItemIds: [...workItemIds],
    });
    return true;
  }

  async findChangeTimes(repositoryId: string, numbers: number[]): Promise<Map<number, string>> {
    return new Map(
      [...this.stored.values()]
        .map(({ pullRequest }) => pullRequest)
        .filter((one) => one.repositoryId === repositoryId && numbers.includes(one.number))
        .map((one) => [one.number, one.changedAt]),
    );
  }

  async findByWorkItem(
    workspaceId: string,
    workItemId: string,
    limit: number,
  ): Promise<{ pullRequests: PullRequest[]; count: number }> {
    const found = [...this.stored.values()]
      .filter(
        ({ pullRequest, workItemIds }) =>
          pullRequest.workspaceId === workspaceId && workItemIds.includes(workItemId),
      )
      .map(({ pullRequest }) => ({ ...pullRequest }))
      .sort((a, b) => Date.parse(b.openedAt) - Date.parse(a.openedAt) || b.number - a.number);
    return { pullRequests: found.slice(0, limit), count: found.length };
  }
}
