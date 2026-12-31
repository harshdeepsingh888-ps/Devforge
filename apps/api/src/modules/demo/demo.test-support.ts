import { randomUUID } from "node:crypto";

import { buildApp } from "../../app.js";
import { InMemoryUserRepository } from "../auth/repositories/memory/in-memory-user.repository.js";
import type { SessionRepository } from "../auth/repositories/session/session.repository.js";
import { JwtAccessTokenService } from "../auth/security/jwt.service.js";
import { Sha256RefreshTokenService } from "../auth/security/refresh-token.service.js";
import type {
  AuthSession,
  CreateSessionInput,
} from "../auth/session.types.js";
import { AuthenticationService } from "../auth/services/authentication/authentication.service.js";
import { Argon2PasswordService } from "../auth/services/password.service.js";
import { InMemoryArchitectureLinkRepository } from "../architecture/repositories/memory/in-memory-architecture-link.repository.js";
import { InMemoryArchitectureDecisionRepository } from "../architecture/repositories/memory/in-memory-architecture.repository.js";
import { InMemoryDeploymentRepository } from "../cicd/repositories/memory/in-memory-deployment.repository.js";
import { InMemoryPipelineRunRepository } from "../cicd/repositories/memory/in-memory-pipeline-run.repository.js";
import { InMemoryPipelineRepository } from "../cicd/repositories/memory/in-memory-pipeline.repository.js";
import { InMemoryCommitRepository } from "../git/repositories/memory/in-memory-commit.repository.js";
import { InMemoryGitLinkRepository } from "../git/repositories/memory/in-memory-git-link.repository.js";
import { InMemoryPullRequestRepository } from "../git/repositories/memory/in-memory-pull-request.repository.js";
import { InMemoryRepositoryRepository } from "../git/repositories/memory/in-memory-repository.repository.js";
import { RegistrationService } from "../auth/services/registration.service.js";
import {
  InMemoryProjectRepository,
} from "../projects/project.repository.js";
import { InMemoryCommentRepository } from "../work-management/repositories/memory/in-memory-comment.repository.js";
import { InMemoryWorkItemHistoryRepository } from "../work-management/repositories/memory/in-memory-work-item-history.repository.js";
import { InMemoryWorkItemRepository } from "../work-management/repositories/memory/in-memory-work-item.repository.js";
import { InMemoryWorkflowRepository } from "../work-management/repositories/memory/in-memory-workflow.repository.js";
import { WorkItemService } from "../work-management/services/work-item.service.js";
import { InMemoryTeamRepository } from "../workspaces/repositories/memory/in-memory-team.repository.js";
import { InMemoryWorkspaceRepository } from "../workspaces/repositories/memory/in-memory-workspace.repository.js";
import { WorkspaceService } from "../workspaces/services/workspace.service.js";
import { InMemoryDemoRepository } from "./demo.repository.js";
import {
  DemoService,
  type DemoServiceOptions,
} from "./demo.service.js";

class InMemorySessionRepository implements SessionRepository {
  private readonly sessions = new Map<string, AuthSession>();

  async create(input: CreateSessionInput): Promise<AuthSession> {
    const timestamp = new Date().toISOString();
    const session: AuthSession = {
      id: randomUUID(),
      userId: input.userId,
      refreshTokenHash: input.refreshTokenHash,
      status: "ACTIVE",
      expiresAt: input.expiresAt,
      lastUsedAt: timestamp,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    this.sessions.set(session.id, session);
    return session;
  }

  async findById(sessionId: string): Promise<AuthSession | null> {
    return this.sessions.get(sessionId) ?? null;
  }

  async findByRefreshTokenHash(
    refreshTokenHash: string,
  ): Promise<AuthSession | null> {
    for (const session of this.sessions.values()) {
      if (session.refreshTokenHash === refreshTokenHash) return session;
    }
    return null;
  }

  async rotateRefreshToken(): Promise<AuthSession | null> {
    return null;
  }

  async touch(): Promise<AuthSession | null> {
    return null;
  }

  async revoke(): Promise<AuthSession | null> {
    return null;
  }

  async revokeAllForUser(): Promise<number> {
    return 0;
  }
}

/** The whole demo stack on in-memory repositories, for tests without a database. */
export function buildDemoStack(options: {
  demo?: DemoServiceOptions;
  demoEnabled?: boolean;
  demoMaxPerAddressPerHour?: number;
} = {}) {
  const users = new InMemoryUserRepository();
  const passwords = new Argon2PasswordService();
  const accessTokens = new JwtAccessTokenService({
    secret: "demo-test-signing-secret-that-is-long-enough-32b",
    issuer: "devforge-test",
    audience: "devforge-test",
    expiresInSeconds: 900,
  });

  const authenticationService = new AuthenticationService({
    users,
    passwords,
    registration: new RegistrationService({
      userRepository: users,
      passwordService: passwords,
    }),
    sessions: new InMemorySessionRepository(),
    refreshTokens: new Sha256RefreshTokenService(),
    accessTokens,
    configuration: { refreshTokenExpiresInSeconds: 3_600 },
  });

  const teamRepository = new InMemoryTeamRepository();
  const workItemRepository = new InMemoryWorkItemRepository();
  const workspaceRepository = new InMemoryWorkspaceRepository({
    teamRepository,
    workItemRepository,
  });
  const projectRepository = new InMemoryProjectRepository();
  const workflowRepository = new InMemoryWorkflowRepository();
  const commentRepository = new InMemoryCommentRepository();
  const historyRepository = new InMemoryWorkItemHistoryRepository();

  const workItemService = new WorkItemService(
    workItemRepository,
    workflowRepository,
    workspaceRepository,
    projectRepository,
    teamRepository,
    commentRepository,
    historyRepository,
  );

  const runs = new InMemoryPipelineRunRepository();
  const commits = new InMemoryCommitRepository();
  const delivery = {
    adrs: new InMemoryArchitectureDecisionRepository(),
    architectureLinks: new InMemoryArchitectureLinkRepository(),
    repositories: new InMemoryRepositoryRepository(),
    commits,
    gitLinks: new InMemoryGitLinkRepository(),
    pullRequests: new InMemoryPullRequestRepository(),
    pipelines: new InMemoryPipelineRepository(),
    runs,
    deployments: new InMemoryDeploymentRepository(runs, commits),
  };

  const demoService = new DemoService({
    users,
    passwords,
    authentication: authenticationService,
    workspaceService: new WorkspaceService(workspaceRepository),
    workspaceRepository,
    projects: projectRepository,
    workItems: workItemService,
    workflows: workflowRepository,
    delivery,
    demoRepository: new InMemoryDemoRepository(users),
    ...(options.demo && { options: options.demo }),
  });

  const app = buildApp({
    serverOptions: { logger: false },
    accessTokenService: accessTokens,
    authenticationService,
    userRepository: users,
    workspaceRepository,
    teamRepository,
    projectRepository,
    workItemRepository,
    workflowRepository,
    commentRepository,
    workItemHistoryRepository: historyRepository,
    workItemService,
    adrRepository: delivery.adrs,
    architectureLinkRepository: delivery.architectureLinks,
    repositoryRepository: delivery.repositories,
    commitRepository: commits,
    gitLinkRepository: delivery.gitLinks,
    pullRequestRepository: delivery.pullRequests,
    pipelineRepository: delivery.pipelines,
    pipelineRunRepository: runs,
    deploymentRepository: delivery.deployments,
    ...(options.demoEnabled !== false && { demoService }),
    demoMaxPerAddressPerHour: options.demoMaxPerAddressPerHour,
  });

  return {
    app,
    users,
    demoService,
    workItemRepository,
    commentRepository,
    historyRepository,
    workspaceRepository,
    workflowRepository,
  };
}
