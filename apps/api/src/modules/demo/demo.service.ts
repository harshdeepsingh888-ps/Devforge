import { randomBytes } from "node:crypto";

import type { AuthUser } from "../auth/auth.types.js";
import type { AuthenticationResult } from "../auth/authentication.types.js";
import type { UserRepository } from "../auth/repositories/user.repository.js";
import type { PasswordService } from "../auth/services/password.service.js";
import type { ProjectRepository } from "../projects/project.repository.js";
import type { WorkflowRepository } from "../work-management/repositories/workflow.repository.js";
import type { WorkItemService } from "../work-management/services/work-item.service.js";
import type { WorkspaceService } from "../workspaces/services/workspace.service.js";
import type { WorkspaceRepository } from "../workspaces/workspace.repository.js";
import {
  seedDemoDelivery,
  type DemoDeliveryRepositories,
} from "./demo-delivery.js";
import {
  DemoRateLimitedError,
  DemoUnavailableError,
} from "./demo.errors.js";
import type { DemoRepository } from "./demo.repository.js";
import {
  DEMO_COMMENTS,
  DEMO_ITEMS,
  DEMO_PEOPLE,
  DEMO_PROJECT,
  DEMO_VISITOR_NAME,
  DEMO_WORKSPACE_NAME,
  type DemoStateName,
} from "./demo.seed.js";

const HOUR_MS = 60 * 60 * 1_000;

/** The visitor plus the teammates. Used to turn account counts into demo counts. */
const ACCOUNTS_PER_DEMO = 1 + DEMO_PEOPLE.length;

/**
 * The domain is reserved for tests (RFC 2606), so no mail to these made-up
 * addresses can ever reach a real person.
 */
const DEMO_EMAIL_DOMAIN = "demo.devforge.test";

/** Whether an account was made by "Try the demo", so by an anonymous visitor. */
export function isDemoEmail(email: string): boolean {
  return email.toLowerCase().endsWith(`@${DEMO_EMAIL_DOMAIN}`);
}

export interface DemoSession extends AuthenticationResult {
  workspaceId: string;
  projectId: string;
}

export interface DemoServiceOptions {
  /** How long a demo lives before the next start-up sweeps it. */
  ttlMs?: number;
  /** Demos alive at once, across all visitors. */
  maxLiveDemos?: number;
  /** Demos started in any one hour, across all visitors. */
  maxDemosPerHour?: number;
  /** Expired accounts removed per sweep, so one visitor never waits for a backlog. */
  purgeBatchSize?: number;
  now?: () => Date;
}

export interface DemoServiceDependencies {
  users: UserRepository;
  passwords: PasswordService;
  authentication: {
    startSessionForNewUser(user: AuthUser): Promise<AuthenticationResult>;
  };
  workspaceService: WorkspaceService;
  workspaceRepository: WorkspaceRepository;
  projects: ProjectRepository;
  workItems: WorkItemService;
  workflows: WorkflowRepository;
  delivery: DemoDeliveryRepositories;
  demoRepository: DemoRepository;
  options?: DemoServiceOptions;
}

export class DemoService {
  private readonly ttlMs: number;
  private readonly maxLiveDemos: number;
  private readonly maxDemosPerHour: number;
  private readonly purgeBatchSize: number;
  private readonly now: () => Date;
  private sharedPasswordHash: Promise<string> | undefined;

  constructor(private readonly dependencies: DemoServiceDependencies) {
    const options = dependencies.options ?? {};

    this.ttlMs = options.ttlMs ?? 24 * HOUR_MS;
    this.maxLiveDemos = options.maxLiveDemos ?? 60;
    this.maxDemosPerHour = options.maxDemosPerHour ?? 30;
    this.purgeBatchSize = options.purgeBatchSize ?? 40;
    this.now = options.now ?? (() => new Date());
  }

  /**
   * Makes a throwaway account, fills a workspace for it and signs it in. The
   * request is refused, with nothing written, when too many demos were started
   * in the last hour or too many are alive.
   */
  async start(): Promise<DemoSession> {
    const now = this.now();

    // Free hosting has no scheduler, so old demos are swept here, by whoever
    // starts the next one. A failed sweep never stops a visitor.
    try {
      await this.dependencies.demoRepository.purgeExpired(
        now,
        this.purgeBatchSize,
      );
    } catch {
      // Best effort: the caps below still bound how much can pile up.
    }

    await this.assertCapacity(now);

    const expiresAt = new Date(now.getTime() + this.ttlMs).toISOString();
    const suffix = randomBytes(6).toString("hex");
    const passwordHash = await this.getSharedPasswordHash();

    const visitor = await this.dependencies.users.create({
      email: `you-${suffix}@${DEMO_EMAIL_DOMAIN}`,
      passwordHash,
      displayName: DEMO_VISITOR_NAME,
      demoExpiresAt: expiresAt,
    });

    const teammates = new Map<string, AuthUser>();
    for (const person of DEMO_PEOPLE) {
      teammates.set(
        person.key,
        await this.dependencies.users.create({
          email: `${person.key}-${suffix}@${DEMO_EMAIL_DOMAIN}`,
          passwordHash,
          displayName: person.displayName,
          demoExpiresAt: expiresAt,
        }),
      );
    }

    const workspace = await this.dependencies.workspaceService.createWorkspace({
      name: DEMO_WORKSPACE_NAME,
      slug: `northwind-${suffix}`,
      creatorUserId: visitor.id,
    });

    for (const person of DEMO_PEOPLE) {
      await this.dependencies.workspaceRepository.addMember({
        workspaceId: workspace.id,
        userId: teammates.get(person.key)!.id,
        role: person.role,
      });
    }

    const project = await this.dependencies.projects.create({
      workspaceId: workspace.id,
      name: DEMO_PROJECT.name,
      key: DEMO_PROJECT.key,
      description: DEMO_PROJECT.description,
    });

    await this.seedWork({
      workspaceId: workspace.id,
      projectId: project.id,
      visitor,
      teammates,
    });

    const session =
      await this.dependencies.authentication.startSessionForNewUser(visitor);

    return {
      ...session,
      workspaceId: workspace.id,
      projectId: project.id,
    };
  }

  private async assertCapacity(now: Date): Promise<void> {
    const { demoRepository } = this.dependencies;

    // An account made within the last hour expires later than this moment.
    const startedRecently = Math.ceil(
      (await demoRepository.countUsersExpiringAfter(
        new Date(now.getTime() + this.ttlMs - HOUR_MS),
      )) / ACCOUNTS_PER_DEMO,
    );

    if (startedRecently >= this.maxDemosPerHour) {
      throw new DemoRateLimitedError();
    }

    const alive = Math.ceil(
      (await demoRepository.countUsersExpiringAfter(now)) / ACCOUNTS_PER_DEMO,
    );

    if (alive >= this.maxLiveDemos) {
      throw new DemoUnavailableError();
    }
  }

  /**
   * One real Argon2 hash of a secret nobody ever sees, shared by every demo
   * account. It has to be a valid hash, so that a login attempt for a demo
   * address is answered with a normal "wrong credentials" and not an error,
   * and sharing it means a demo costs no hashing time on the slow free CPU.
   */
  private getSharedPasswordHash(): Promise<string> {
    this.sharedPasswordHash ??= this.dependencies.passwords.hashPassword(
      randomBytes(32).toString("hex"),
    );

    return this.sharedPasswordHash;
  }

  private async seedWork(input: {
    workspaceId: string;
    projectId: string;
    visitor: AuthUser;
    teammates: Map<string, AuthUser>;
  }): Promise<void> {
    const { workItems, workflows } = this.dependencies;
    const { workspaceId, projectId, visitor, teammates } = input;

    const person = (key: string | undefined): AuthUser =>
      (key ? teammates.get(key) : undefined) ?? visitor;

    const itemIds = new Map<string, string>();
    const itemStates = new Map<string, DemoStateName>();
    let stateIds: Map<DemoStateName, string> | undefined;

    for (const item of DEMO_ITEMS) {
      const created = await workItems.createWorkItem({
        workspaceId,
        projectId,
        actorUserId: person(item.assignee).id,
        type: item.type,
        title: item.title,
        description: item.description,
        priority: item.priority,
        storyPoints: item.storyPoints,
        parentId: item.parent ? itemIds.get(item.parent) : undefined,
        assigneeUserId: item.assignee ? person(item.assignee).id : undefined,
      });

      itemIds.set(item.key, created.id);
      itemStates.set(item.key, "Backlog");

      // The default workflow is created with the first item, so its states
      // can only be looked up after that.
      if (!stateIds) {
        const workflow = await workflows.findDefaultWorkflow(workspaceId);
        const states = workflow
          ? await workflows.findStatesByWorkflow(workflow.id)
          : [];

        stateIds = new Map(
          states.map((state) => [state.name as DemoStateName, state.id]),
        );
      }
    }

    for (const item of DEMO_ITEMS) {
      const path: DemoStateName[] =
        item.state === "Done"
          ? ["In Progress", "Done"]
          : item.state === "In Progress"
            ? ["In Progress"]
            : [];

      for (const stateName of path) {
        const targetStateId = stateIds?.get(stateName);

        if (!targetStateId) {
          throw new Error(`The default workflow has no "${stateName}" state.`);
        }

        await workItems.transitionState({
          workspaceId,
          workItemId: itemIds.get(item.key)!,
          actorUserId: person(item.movedBy ?? item.assignee).id,
          targetStateId,
        });
      }
    }

    for (const comment of DEMO_COMMENTS) {
      await workItems.addComment({
        workspaceId,
        workItemId: itemIds.get(comment.item)!,
        actorUserId: person(comment.author).id,
        content: comment.content,
      });
    }

    await seedDemoDelivery(this.dependencies.delivery, {
      workspaceId,
      projectId,
      now: this.now(),
      itemId: (key) => itemIds.get(key)!,
      personId: (key) => person(key).id,
    });
  }
}
