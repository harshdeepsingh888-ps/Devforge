import { InvalidStateTransitionError } from "../../work-management/work-management.errors.js";
import type { WorkItemRepository } from "../../work-management/repositories/work-item.repository.js";
import type { WorkItemHistoryRepository } from "../../work-management/repositories/work-item-history.repository.js";
import type { WorkflowRepository } from "../../work-management/repositories/workflow.repository.js";
import type { WorkItemService } from "../../work-management/services/work-item.service.js";
import type {
  StateCategory,
  StateTransition,
  WorkflowState,
  WorkItem,
} from "../../work-management/work-management.types.js";
import type { WorkspaceRepository } from "../../workspaces/workspace.repository.js";
import type { Commit, Repository } from "../git.types.js";
import type { GitLinkRepository } from "../repositories/git-link.repository.js";

/** A commit that names an item. */
export interface Mention {
  commit: Commit;
  item: WorkItem;
  /** "closes CR-42", not just "CR-42". */
  closes: boolean;
}

export interface MoveContext {
  /** Commits stored just now. The others were seen before. */
  newCommitIds: ReadonlySet<string>;
  isDefaultBranch: boolean;
  /** Asked for later, not told by a push: commits from before the switch do not count. */
  isCatchUp: boolean;
}

/** Items one push can move. More than that is an import, not work on them. */
const MAX_ITEMS = 25;
/** How often it plans again when something else moved the item meanwhile. */
const MAX_TRIES = 4;

const RANK: Record<StateCategory, number> = {
  BACKLOG: 0,
  UNSTARTED: 0,
  STARTED: 1,
  COMPLETED: 2,
  CANCELED: 3,
};

type Target = "STARTED" | "COMPLETED";

/**
 * Moves items the way their commits say, where an admin switched that on: the
 * first commit starts an item, and "closes CR-42" on the default branch finishes
 * it. It moves in the name of that admin, never of the commit's author, whose
 * address anyone can make up.
 */
export class CommitItemMover {
  constructor(
    private readonly deps: {
      items: Pick<WorkItemRepository, "findById">;
      workItems: Pick<WorkItemService, "transitionState">;
      workflows: WorkflowRepository;
      history: WorkItemHistoryRepository;
      workspaces: Pick<WorkspaceRepository, "findMembership">;
      links: GitLinkRepository;
      onError: (error: unknown, itemKey: string) => void;
    },
  ) {}

  /** Off again as soon as the person who switched it on is no admin any more. */
  async isOn(repository: Repository): Promise<boolean> {
    const { movesItemsSince, movesItemsAsUserId: userId, workspaceId } = repository;
    if (!movesItemsSince || !userId) return false;
    const membership = await this.deps.workspaces.findMembership(workspaceId, userId);
    return membership?.role === "OWNER" || membership?.role === "ADMIN";
  }

  /** Never throws: the commits are stored already, and that must not look failed. */
  async apply(
    repository: Repository,
    mentions: readonly Mention[],
    { newCommitIds, isDefaultBranch, isCatchUp }: MoveContext,
  ): Promise<void> {
    if (mentions.length === 0) return;
    try {
      if (!(await this.isOn(repository))) return;
    } catch (error) {
      this.deps.onError(error, mentions[0]!.item.key);
      return;
    }

    const counted = mentions.filter(
      ({ commit }) =>
        !isCatchUp || Date.parse(commit.committedAt) >= Date.parse(repository.movesItemsSince!),
    );
    const byItem = new Map<string, Mention[]>();
    for (const mention of counted) {
      byItem.set(mention.item.id, [...(byItem.get(mention.item.id) ?? []), mention]);
    }

    let handled = 0;
    for (const ofItem of byItem.values()) {
      const closing = isDefaultBranch ? ofItem.filter(({ closes }) => closes) : [];
      const starting = ofItem.filter(({ commit }) => newCommitIds.has(commit.id));
      const actorUserId = repository.movesItemsAsUserId!;

      if (!(await this.close(closing, actorUserId))) {
        if (starting.length === 0) continue;
        await this.attempt(starting, "STARTED", actorUserId);
      }
      if (++handled === MAX_ITEMS) return;
    }
  }

  /**
   * Each commit closes an item once. It can come back: GitHub may deliver a push
   * again, and the server looks for missed commits whenever it starts. Without
   * this an item that a person opened again would be closed again.
   *
   * It is not enough to look at new commits: one that was pushed on a branch is
   * known already when it reaches the default branch, which is when it counts.
   */
  private async close(closing: Mention[], actorUserId: string): Promise<boolean> {
    const claimed: Mention[] = [];
    for (const mention of closing) {
      const { commit, item } = mention;
      try {
        if (await this.deps.links.claimClose(commit.id, item.id)) claimed.push(mention);
      } catch (error) {
        this.deps.onError(error, item.key);
      }
    }
    if (claimed.length === 0) return false;
    await this.attempt(claimed, "COMPLETED", actorUserId);
    return true;
  }

  private async attempt(mentions: Mention[], target: Target, actorUserId: string): Promise<void> {
    if (mentions.length === 0) return;
    const newestFirst = [...mentions].sort(
      (a, b) => Date.parse(b.commit.committedAt) - Date.parse(a.commit.committedAt),
    );
    const { item, commit } = newestFirst[0]!;

    for (let tries = 1; ; tries += 1) {
      try {
        return await this.move(item, commit, target, actorUserId);
      } catch (error) {
        // A second push or a person was faster. Look again, and plan from there.
        if (error instanceof InvalidStateTransitionError && tries < MAX_TRIES) continue;
        this.deps.onError(error, item.key);
        return;
      }
    }
  }

  private async move(
    { workspaceId, id, workflowId }: WorkItem,
    commit: Commit,
    target: Target,
    actorUserId: string,
  ): Promise<void> {
    const [item, states, transitions] = await Promise.all([
      this.deps.items.findById(workspaceId, id),
      this.deps.workflows.findStatesByWorkflow(workflowId),
      this.deps.workflows.findTransitionsByWorkflow(workflowId),
    ]);
    const now = states.find((state) => state.id === item?.workflowStateId);
    if (!item || !now || RANK[now.category] >= RANK[target]) return;
    // Somebody put it with the ideas after this commit was made.
    if (item.ideaSince && Date.parse(item.ideaSince) > Date.parse(commit.committedAt)) return;
    if (await this.wasTakenBack(item, states, target, commit.committedAt)) return;

    // Each step says where it starts from, so that it never pulls back an item that
    // was moved on in the meantime.
    let fromStateId = now.id;
    for (const state of findPath(now, target, states, transitions)) {
      await this.deps.workItems.transitionState({
        workspaceId,
        workItemId: id,
        actorUserId,
        fromStateId,
        targetStateId: state.id,
        via: { commit: { sha: commit.externalId, by: commit.authorName.slice(0, 100) } },
      });
      fromStateId = state.id;
    }
  }

  /** Someone moved it back after the commit was made. They knew better. */
  private async wasTakenBack(
    item: WorkItem,
    states: readonly WorkflowState[],
    target: Target,
    committedAt: string,
  ): Promise<boolean> {
    const rankOf = (stateId: string | null) => {
      const state = states.find(({ id }) => id === stateId);
      return state ? RANK[state.category] : 0;
    };
    const entries = await this.deps.history.findByWorkItem(item.workspaceId, item.id);
    return entries.some(
      ({ action, createdAt, fromStateId, toStateId }) =>
        action === "TRANSITIONED" &&
        Date.parse(createdAt) > Date.parse(committedAt) &&
        rankOf(fromStateId) >= RANK[target] &&
        rankOf(toStateId) < RANK[target],
    );
  }
}

/**
 * The shortest way to a state of that kind through moves the workflow allows, for
 * example Backlog, In Progress, Done. Empty when there is none.
 */
export function findPath(
  from: WorkflowState,
  target: Target,
  states: readonly WorkflowState[],
  transitions: readonly StateTransition[],
): WorkflowState[] {
  const inOrder = [...states].sort((a, b) => a.position - b.position);
  const seen = new Set([from.id]);
  const paths: WorkflowState[][] = [[from]];

  for (const path of paths) {
    const last = path.at(-1)!;
    for (const state of inOrder) {
      if (seen.has(state.id) || state.category === "CANCELED") continue;
      const isAllowed = transitions.some(
        ({ fromStateId, toStateId }) => fromStateId === last.id && toStateId === state.id,
      );
      if (!isAllowed) continue;
      if (state.category === target) return [...path.slice(1), state];
      seen.add(state.id);
      paths.push([...path, state]);
    }
  }
  return [];
}
