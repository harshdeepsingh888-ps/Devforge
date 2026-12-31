import helmet from "@fastify/helmet";
import swagger from "@fastify/swagger";
import swaggerUi from "@fastify/swagger-ui";
import Fastify, {
  LogController,
  type FastifyInstance,
  type FastifyServerOptions,
} from "fastify";

import { accessKeyRoutes } from "./modules/access-keys/access-key.routes.js";
import type { AccessKeyService } from "./modules/access-keys/access-key.service.js";
import { accountRoutes } from "./modules/account/account.routes.js";
import type { AccountService } from "./modules/account/account.service.js";
import { connectionRoutes } from "./modules/connections/connection.routes.js";
import type { ConnectionService } from "./modules/connections/connection.service.js";
import { oauthRoutes } from "./modules/connections/oauth.routes.js";
import { mcpRoutes } from "./modules/mcp/mcp.routes.js";
import {
  authRoutes,
  type AuthenticationServiceContract,
} from "./modules/auth/routes/auth.routes.js";
import {
  InMemoryProjectRepository,
  type ProjectRepository,
} from "./modules/projects/project.repository.js";
import { projectRoutes } from "./modules/projects/project.routes.js";
import {
  demoRoutes,
  type DemoRoutesOptions,
} from "./modules/demo/demo.routes.js";
import { hasNullCharacter } from "./http/null-character.js";
import { pathOnly } from "./http/path-only.js";
import {
  KnownAssistants,
  MAX_PER_ADDRESS,
  MAX_PER_PERSON,
  registerRequestLimits,
} from "./http/request-limits.js";
import { readinessRoutes } from "./routes/readiness.routes.js";
import { webAssetsPlugin, type WebAssetsOptions } from "./routes/web-assets.js";
import type { AccessTokenService } from "./modules/auth/security/jwt.service.js";
import { JwtAccessTokenService } from "./modules/auth/security/jwt.service.js";
import { authenticationPlugin } from "./modules/auth/plugins/authentication.plugin.js";
import { InMemoryWorkspaceRepository } from "./modules/workspaces/repositories/memory/in-memory-workspace.repository.js";
import type { WorkspaceRepository } from "./modules/workspaces/workspace.repository.js";
import { WorkspaceService } from "./modules/workspaces/services/workspace.service.js";
import { workspaceRoutes } from "./modules/workspaces/routes/workspace.routes.js";
import { InMemoryTeamRepository } from "./modules/workspaces/repositories/memory/in-memory-team.repository.js";
import type { TeamRepository } from "./modules/workspaces/repositories/team.repository.js";
import { TeamService } from "./modules/workspaces/services/team.service.js";
import { InMemoryInvitationRepository } from "./modules/workspaces/repositories/memory/in-memory-invitation.repository.js";
import type { InvitationRepository } from "./modules/workspaces/repositories/invitation.repository.js";
import { InvitationService } from "./modules/workspaces/services/invitation.service.js";
import {
  invitationRoutes,
  workspaceInvitationRoutes,
} from "./modules/workspaces/routes/invitation.routes.js";
import { workspaceMemberRoutes } from "./modules/workspaces/routes/member.routes.js";
import { InMemoryUserRepository } from "./modules/auth/repositories/memory/in-memory-user.repository.js";
import type { UserRepository } from "./modules/auth/repositories/user.repository.js";
import { InMemoryWorkflowRepository } from "./modules/work-management/repositories/memory/in-memory-workflow.repository.js";
import type { WorkflowRepository } from "./modules/work-management/repositories/workflow.repository.js";
import { InMemoryWorkItemRepository } from "./modules/work-management/repositories/memory/in-memory-work-item.repository.js";
import type { WorkItemRepository } from "./modules/work-management/repositories/work-item.repository.js";
import { InMemoryCommentRepository } from "./modules/work-management/repositories/memory/in-memory-comment.repository.js";
import type { CommentRepository } from "./modules/work-management/repositories/comment.repository.js";
import { InMemoryWorkItemHistoryRepository } from "./modules/work-management/repositories/memory/in-memory-work-item-history.repository.js";
import type { WorkItemHistoryRepository } from "./modules/work-management/repositories/work-item-history.repository.js";
import { WorkItemService } from "./modules/work-management/services/work-item.service.js";
import { workManagementRoutes } from "./modules/work-management/work-management.routes.js";
import { InMemoryRepositoryRepository } from "./modules/git/repositories/memory/in-memory-repository.repository.js";
import type { RepositoryRepository } from "./modules/git/repositories/repository.repository.js";
import { InMemoryCommitRepository } from "./modules/git/repositories/memory/in-memory-commit.repository.js";
import type { CommitRepository } from "./modules/git/repositories/commit.repository.js";
import { InMemoryGitLinkRepository } from "./modules/git/repositories/memory/in-memory-git-link.repository.js";
import type { GitLinkRepository } from "./modules/git/repositories/git-link.repository.js";
import { InMemoryPullRequestRepository } from "./modules/git/repositories/memory/in-memory-pull-request.repository.js";
import type { PullRequestRepository } from "./modules/git/repositories/pull-request.repository.js";
import { InMemoryArchitectureDecisionRepository } from "./modules/architecture/repositories/memory/in-memory-architecture.repository.js";
import type { ArchitectureDecisionRepository } from "./modules/architecture/repositories/architecture.repository.js";
import type { CommitSource } from "./modules/git/github/commit-source.js";
import { validationMessage } from "./infrastructure/validation-message.js";
import { GitService } from "./modules/git/services/git.service.js";
import { isDemoEmail } from "./modules/demo/demo.service.js";
import { gitRoutes } from "./modules/git/routes/git.routes.js";
import { githubWebhookRoutes } from "./modules/git/routes/github-webhook.routes.js";
import { InMemoryTechnicalSpecificationRepository } from "./modules/architecture/repositories/memory/in-memory-spec.repository.js";
import type { TechnicalSpecificationRepository } from "./modules/architecture/repositories/spec.repository.js";
import { InMemoryArchitectureLinkRepository } from "./modules/architecture/repositories/memory/in-memory-architecture-link.repository.js";
import type { ArchitectureLinkRepository } from "./modules/architecture/repositories/architecture-link.repository.js";
import { ArchitectureService } from "./modules/architecture/services/architecture.service.js";
import { architectureRoutes } from "./modules/architecture/routes/architecture.routes.js";
import { InMemoryPipelineRepository } from "./modules/cicd/repositories/memory/in-memory-pipeline.repository.js";
import type { PipelineRepository } from "./modules/cicd/repositories/pipeline.repository.js";
import { InMemoryPipelineRunRepository } from "./modules/cicd/repositories/memory/in-memory-pipeline-run.repository.js";
import type { PipelineRunRepository } from "./modules/cicd/repositories/pipeline-run.repository.js";
import { InMemoryBuildLogRepository } from "./modules/cicd/repositories/memory/in-memory-build-log.repository.js";
import type { BuildLogRepository } from "./modules/cicd/repositories/build-log.repository.js";
import { InMemoryDeploymentRepository } from "./modules/cicd/repositories/memory/in-memory-deployment.repository.js";
import type { DeploymentRepository } from "./modules/cicd/repositories/deployment.repository.js";
import { CicdService } from "./modules/cicd/services/cicd.service.js";
import { cicdRoutes } from "./modules/cicd/routes/cicd.routes.js";
import { InMemoryItemThreadRepository } from "./modules/traceability/in-memory-item-thread.repository.js";
import { InMemoryReleasedCommitRepository } from "./modules/traceability/in-memory-released-commit.repository.js";
import type { ItemThreadRepository } from "./modules/traceability/item-thread.js";
import type { ReleasedCommitRepository } from "./modules/traceability/release.js";
import { traceabilityRoutes } from "./modules/traceability/traceability.routes.js";
import { InMemoryProjectActivityRepository } from "./modules/project-standing/in-memory-project-activity.repository.js";
import {
  InMemoryProjectNoteRepository,
  type ProjectNoteRepository,
} from "./modules/project-standing/project-note.repository.js";
import type { ProjectActivityRepository } from "./modules/project-standing/project-activity.js";
import { CommitItemMover } from "./modules/git/services/commit-item-mover.js";
import type { SearchRepository } from "./modules/search/search.repository.js";
import { searchRoutes } from "./modules/search/search.routes.js";
import {
  InMemoryProjectReleaseRepository,
  type ProjectReleaseRepository,
} from "./modules/project-standing/project-release.repository.js";
import { ProjectReleasesService } from "./modules/project-standing/project-releases.service.js";
import { projectStandingRoutes } from "./modules/project-standing/project-standing.routes.js";
import { ProjectStandingService } from "./modules/project-standing/project-standing.service.js";

export const API_BODY_LIMIT_BYTES = 16 * 1024;

const DEFAULT_JWT_SECRET =
  "devforge-default-development-jwt-signing-secret-key-32bytes";

function isValidationError(
  error: unknown,
): error is {
  validation: unknown;
} {
  return (
    typeof error === "object" &&
    error !== null &&
    "validation" in error
  );
}

const CLIENT_ERROR_RESPONSES = new Map<
  number,
  { error: string; message: string }
>([
  [
    400,
    {
      error: "BAD_REQUEST",
      message: "The request could not be understood.",
    },
  ],
  [
    415,
    {
      error: "UNSUPPORTED_MEDIA_TYPE",
      message: "Unsupported content type.",
    },
  ],
]);

const GENERIC_CLIENT_ERROR_RESPONSE = {
  error: "CLIENT_ERROR",
  message: "The request could not be processed.",
};

function isHttpError(
  error: unknown,
): error is {
  statusCode: number;
  code?: string;
} {
  return (
    typeof error === "object" &&
    error !== null &&
    "statusCode" in error &&
    typeof error.statusCode === "number"
  );
}

export interface BuildAppOptions {
  serverOptions?: FastifyServerOptions;
  projectRepository?: ProjectRepository;
  workspaceRepository?: WorkspaceRepository;
  workspaceService?: WorkspaceService;
  teamRepository?: TeamRepository;
  teamService?: TeamService;
  userRepository?: UserRepository;
  invitationRepository?: InvitationRepository;
  invitationService?: InvitationService;
  workflowRepository?: WorkflowRepository;
  workItemRepository?: WorkItemRepository;
  commentRepository?: CommentRepository;
  workItemHistoryRepository?: WorkItemHistoryRepository;
  workItemService?: WorkItemService;
  authenticationService?:
    AuthenticationServiceContract;
  /** People's own account settings. Left out, the routes do not exist. */
  accountService?: AccountService | undefined;
  /** Keys for tools such as Claude, and /mcp, which takes them. Left out, neither exists. */
  accessKeyService?: AccessKeyService | undefined;
  /** Lets assistants sign in. Without it they need an access key. */
  connectionService?: ConnectionService | undefined;
  /**
   * Turns on POST /api/demo/sessions ("Try the demo"). Left out, the route does
   * not exist and answers 404. See server.ts, where DEMO_ENABLED decides.
   */
  demoService?: DemoRoutesOptions["demoService"] | undefined;
  /** Demos one client address may start per hour. */
  demoMaxPerAddressPerHour?: number | undefined;
  accessTokenService?: AccessTokenService;
  /** Asked for commits whose push never arrived. Left out, nothing is fetched. */
  commitSource?: CommitSource | undefined;
  /**
   * Each connected repository's GitHub webhook secret is worked out from this.
   * Left out, the webhook routes do not exist, so nothing accepts deliveries
   * signed with a value anybody could know.
   */
  webhookMasterSecret?: string | undefined;
  repositoryRepository?: RepositoryRepository;
  commitRepository?: CommitRepository;
  gitLinkRepository?: GitLinkRepository;
  pullRequestRepository?: PullRequestRepository;
  adrRepository?: ArchitectureDecisionRepository;
  specRepository?: TechnicalSpecificationRepository;
  architectureLinkRepository?: ArchitectureLinkRepository;
  architectureService?: ArchitectureService;
  pipelineRepository?: PipelineRepository;
  pipelineRunRepository?: PipelineRunRepository;
  buildLogRepository?: BuildLogRepository;
  itemThreadRepository?: ItemThreadRepository;
  projectActivityRepository?: ProjectActivityRepository;
  projectNoteRepository?: ProjectNoteRepository;
  projectReleaseRepository?: ProjectReleaseRepository;
  releasedCommitRepository?: ReleasedCommitRepository;
  /** Without it there is no search: only a database can answer. */
  searchRepository?: SearchRepository;
  deploymentRepository?: DeploymentRepository;
  cicdService?: CicdService;
  /**
   * Used by GET /ready to confirm the database answers. Pass it in production
   * (see server.ts); without it /ready only reports that the process is up.
   */
  readinessCheck?: (() => Promise<void>) | undefined;
  readinessTimeoutMs?: number | undefined;
  /**
   * Serve the built web app from this API (one origin, no CORS). Unset in
   * development, where Vite serves the app, and in tests.
   */
  webAssets?: WebAssetsOptions | undefined;
  /**
   * Add the client address (as resolved with TRUST_PROXY) and the raw
   * X-Forwarded-For header to the request log. For finding the right
   * TRUST_PROXY hop count on a new host; off by default because they are
   * personal data.
   */
  logClientAddress?: boolean | undefined;
}

declare module "fastify" {
  interface FastifyInstance {
    /** For the server's own work outside of requests, so that it is built once. */
    gitService: GitService;
  }
}

export function buildApp(
  options: BuildAppOptions = {},
): FastifyInstance {
  const app = Fastify({
    logger: true,
    logController: new LogController({
      disableRequestLogging: true,
    }),
    bodyLimit: API_BODY_LIMIT_BYTES,
    ajv: {
      customOptions: {
        removeAdditional: false,
      },
    },
    ...options.serverOptions,
  });

  const accessTokenService =
    options.accessTokenService ??
    new JwtAccessTokenService({
      secret: DEFAULT_JWT_SECRET,
      issuer: "devforge",
      audience: "devforge-api",
      expiresInSeconds: 900,
    });

  void app.register(authenticationPlugin, {
    accessTokens: accessTokenService,
  });

  const projectRepository =
    options.projectRepository ??
    new InMemoryProjectRepository();

  const teamRepository =
    options.teamRepository ?? new InMemoryTeamRepository();

  const workItemRepository =
    options.workItemRepository ?? new InMemoryWorkItemRepository();

  // Removing a member also clears their team memberships and assignments,
  // so the in-memory default needs the repositories that hold those.
  const workspaceRepository =
    options.workspaceRepository ??
    new InMemoryWorkspaceRepository({ teamRepository, workItemRepository });

  const workspaceService =
    options.workspaceService ??
    new WorkspaceService(workspaceRepository);

  const teamService =
    options.teamService ??
    new TeamService(teamRepository, workspaceRepository);

  const userRepository =
    options.userRepository ?? new InMemoryUserRepository();

  const invitationRepository =
    options.invitationRepository ??
    new InMemoryInvitationRepository(workspaceRepository);

  const invitationService =
    options.invitationService ??
    new InvitationService(
      invitationRepository,
      workspaceRepository,
      userRepository,
    );

  const workflowRepository =
    options.workflowRepository ?? new InMemoryWorkflowRepository();

  const commentRepository =
    options.commentRepository ?? new InMemoryCommentRepository();

  const workItemHistoryRepository =
    options.workItemHistoryRepository ?? new InMemoryWorkItemHistoryRepository();

  const workItemService =
    options.workItemService ??
    new WorkItemService(
      workItemRepository,
      workflowRepository,
      workspaceRepository,
      projectRepository,
      teamRepository,
      commentRepository,
      workItemHistoryRepository,
    );

  const gitRepositoryRepository =
    options.repositoryRepository ?? new InMemoryRepositoryRepository();

  const commitRepository =
    options.commitRepository ?? new InMemoryCommitRepository();

  const gitLinkRepository =
    options.gitLinkRepository ?? new InMemoryGitLinkRepository();

  const pullRequestRepository =
    options.pullRequestRepository ?? new InMemoryPullRequestRepository();

  const adrRepository =
    options.adrRepository ?? new InMemoryArchitectureDecisionRepository();

  const specRepository =
    options.specRepository ?? new InMemoryTechnicalSpecificationRepository();

  const architectureLinkRepository =
    options.architectureLinkRepository ?? new InMemoryArchitectureLinkRepository();

  const architectureService =
    options.architectureService ??
    new ArchitectureService(
      adrRepository,
      specRepository,
      architectureLinkRepository,
      workspaceRepository,
      projectRepository,
      workItemRepository,
    );

  const gitService = new GitService(
    gitRepositoryRepository,
    commitRepository,
    gitLinkRepository,
    workItemRepository,
    adrRepository,
    options.commitSource,
    new CommitItemMover({
      items: workItemRepository,
      workItems: workItemService,
      workflows: workflowRepository,
      history: workItemHistoryRepository,
      workspaces: workspaceRepository,
      links: gitLinkRepository,
      onError: (err, item) =>
        app.log.warn({ err, item }, "A commit could not move its item"),
    }),
    projectRepository,
    pullRequestRepository,
  );
  app.decorate("gitService", gitService);

  const pipelineRepository =
    options.pipelineRepository ?? new InMemoryPipelineRepository();

  const pipelineRunRepository =
    options.pipelineRunRepository ?? new InMemoryPipelineRunRepository();

  const buildLogRepository =
    options.buildLogRepository ?? new InMemoryBuildLogRepository();

  const deploymentRepository =
    options.deploymentRepository ??
    new InMemoryDeploymentRepository(pipelineRunRepository, commitRepository);

  const itemThreadRepository =
    options.itemThreadRepository ??
    new InMemoryItemThreadRepository({
      adrs: adrRepository,
      architectureLinks: architectureLinkRepository,
      commits: commitRepository,
      gitLinks: gitLinkRepository,
      pullRequests: pullRequestRepository,
      pipelines: pipelineRepository,
      runs: pipelineRunRepository,
      deployments: deploymentRepository,
    });

  const projectReleasesService = new ProjectReleasesService({
    projects: projectRepository,
    workItems: workItemRepository,
    workflows: workflowRepository,
    users: userRepository,
    releases: options.projectReleaseRepository ?? new InMemoryProjectReleaseRepository(),
  });
  const projectStandingService = new ProjectStandingService({
    projects: projectRepository,
    workItems: workItemRepository,
    workflows: workflowRepository,
    adrs: adrRepository,
    comments: commentRepository,
    users: userRepository,
    workspaces: workspaceRepository,
    notes: options.projectNoteRepository ?? new InMemoryProjectNoteRepository(),
    activity:
      options.projectActivityRepository ??
      new InMemoryProjectActivityRepository({
        workItems: workItemRepository,
        comments: commentRepository,
        history: workItemHistoryRepository,
        commits: commitRepository,
        gitLinks: gitLinkRepository,
      }),
  });

  const releasedCommitRepository =
    options.releasedCommitRepository ??
    new InMemoryReleasedCommitRepository(
      commitRepository,
      gitLinkRepository,
      workItemRepository,
    );

  const cicdService =
    options.cicdService ??
    new CicdService(
      pipelineRepository,
      pipelineRunRepository,
      buildLogRepository,
      deploymentRepository,
      commitRepository,
      projectRepository,
      gitLinkRepository,
    );

  void app.register(swagger, {
    openapi: {
      openapi: "3.0.3",
      info: {
        title: "DevForge API",
        description:
          `Backend API for the DevForge developer operating system. Requests a minute: ${MAX_PER_PERSON} for each signed-in person, as many for their assistants, and ${MAX_PER_ADDRESS} for an address that is not signed in. More are answered with 429.`,
        version: "0.1.0",
      },
      components: {
        securitySchemes: {
          bearerAuth: {
            type: "http",
            scheme: "bearer",
            bearerFormat: "JWT",
            description: "Enter your DevForge JWT access token.",
          },
        },
      },
      security: [
        {
          bearerAuth: [],
        },
      ],
      tags: [
        {
          name: "System",
          description:
            "API health and readiness endpoints.",
        },
        {
          name: "Authentication",
          description:
            "User registration and authentication endpoints.",
        },
        {
          name: "Workspaces",
          description:
            "DevForge organization & multi-tenant workspace management endpoints.",
        },
        {
          name: "Invitations",
          description:
            "Workspace invitation lifecycle: invite, list, revoke, preview, and accept.",
        },
        {
          name: "Projects",
          description:
            "DevForge project management endpoints.",
        },
        {
          name: "Work Management",
          description:
            "DevForge work items, hierarchy, state transitions, workflows, and comments endpoints.",
        },
        {
          name: "Git",
          description: "Commits reported by GitHub.",
        },
      ],
    },
  });

  void app.register(swaggerUi, {
    routePrefix: "/docs",
    uiConfig: {
      docExpansion: "list",
      deepLinking: true,
    },
    staticCSP: true,
    transformStaticCSP: (header) => header,
  });

  void app.register(helmet);

  // Registered after helmet so the app's files get the same security headers
  // (including the Content-Security-Policy) as the API's responses.
  if (options.webAssets) {
    void app.register(webAssetsPlugin, options.webAssets);
  }

  app.addHook("preValidation", async (request, reply) => {
    if (hasNullCharacter(request.body, request.query, request.params)) {
      return reply.code(400).send({
        error: "VALIDATION_ERROR",
        message: "The text has a character that cannot be stored.",
        requestId: request.id,
      });
    }
  });

  app.addHook(
    "onResponse",
    async (request, reply) => {
      request.log.info(
        {
          requestId: request.id,
          method: request.method,
          url: pathOnly(request.url),
          statusCode: reply.statusCode,
          durationMs: reply.elapsedTime,
          ...(options.logClientAddress
            ? {
                ip: request.ip,
                forwardedFor: request.headers["x-forwarded-for"],
              }
            : {}),
        },
        "Request completed",
      );
    },
  );

  app.setErrorHandler(
    (error, request, reply) => {
      // Client mistakes (4xx) are expected traffic, so they are logged below
      // error level; anything else is a genuine server fault.
      const isClientError =
        isValidationError(error) ||
        (isHttpError(error) &&
          error.statusCode >= 400 &&
          error.statusCode <= 499);

      request.log[isClientError ? "warn" : "error"](
        {
          err: error,
          requestId: request.id,
          method: request.method,
          url: pathOnly(request.url),
        },
        "Request error",
      );

      if (isValidationError(error)) {
        return reply.code(400).send({
          error: "VALIDATION_ERROR",
          message: validationMessage(error.validation),
          requestId: request.id,
        });
      }

      if (
        isHttpError(error) &&
        error.statusCode === 413
      ) {
        return reply.code(413).send({
          error: "PAYLOAD_TOO_LARGE",
          message: `This is too large. At most ${Math.floor(
            (request.routeOptions.bodyLimit ?? API_BODY_LIMIT_BYTES) / 1024,
          )} KB fit.`,
          requestId: request.id,
        });
      }

      if (
        isHttpError(error) &&
        error.statusCode === 429
      ) {
        return reply.code(429).send({
          error: "RATE_LIMIT_EXCEEDED",
          message:
            "Too many requests. Please try again later.",
          requestId: request.id,
        });
      }

      // Other client mistakes Fastify already classifies as 4xx (empty or
      // malformed JSON body, unsupported media type, ...). Only the status
      // is reused: the body is generic and never echoes request content or
      // the underlying error text.
      if (
        isHttpError(error) &&
        error.statusCode >= 400 &&
        error.statusCode <= 499
      ) {
        const clientError =
          CLIENT_ERROR_RESPONSES.get(error.statusCode) ??
          GENERIC_CLIENT_ERROR_RESPONSE;

        return reply.code(error.statusCode).send({
          error: clientError.error,
          message: clientError.message,
          requestId: request.id,
        });
      }

      return reply.code(500).send({
        error: "INTERNAL_SERVER_ERROR",
        message:
          "An unexpected error occurred.",
        requestId: request.id,
      });
    },
  );

  void app.register(
    async function applicationRoutes(
      application,
    ) {
      const knownAssistants = new KnownAssistants();
      await registerRequestLimits(application, accessTokenService, knownAssistants);

      application.get(
        "/health",
        {
          schema: {
            tags: ["System"],
            summary: "Check API health",
            description:
              "Confirms that the DevForge API process is running.",
          },
        },
        async () => ({
          status: "ok",
          service: "devforge-api",
          timestamp:
            new Date().toISOString(),
        }),
      );

      await application.register(
        readinessRoutes,
        {
          checkDatabase: options.readinessCheck,
          timeoutMs: options.readinessTimeoutMs,
        },
      );

      if (options.authenticationService) {
        await application.register(
          authRoutes,
          {
            prefix: "/api/auth",
            authenticationService:
              options.authenticationService,
          },
        );
      }

      if (options.accountService) {
        await application.register(accountRoutes, {
          prefix: "/api/account",
          accountService: options.accountService,
        });
      }

      if (options.accessKeyService) {
        await application.register(accessKeyRoutes, {
          prefix: "/api/account/keys",
          accessKeyService: options.accessKeyService,
        });
        await application.register(mcpRoutes, {
          knownAssistants,
          accessKeyService: options.accessKeyService,
          connectionService: options.connectionService,
          workspaceService,
          workItemService,
          architectureService,
          projectStandingService,
          projectReleasesService,
          threads: itemThreadRepository,
          search: options.searchRepository,
          projects: projectRepository,
          workItems: workItemRepository,
          workflows: workflowRepository,
          comments: commentRepository,
        });
      }

      if (options.connectionService) {
        const { connectionService } = options;
        await application.register(oauthRoutes, { connectionService });
        await application.register(connectionRoutes, {
          prefix: "/api/account/connections",
          connectionService,
        });
      }

      if (options.demoService) {
        await application.register(
          demoRoutes,
          {
            prefix: "/api/demo",
            demoService: options.demoService,
            ...(options.demoMaxPerAddressPerHour !== undefined && {
              maxPerAddressPerHour: options.demoMaxPerAddressPerHour,
            }),
          },
        );
      }

      await application.register(
        workspaceRoutes,
        {
          prefix: "/api/workspaces",
          service: workspaceService,
          teamService,
        },
      );

      await application.register(
        workspaceMemberRoutes,
        {
          prefix: "/api/workspaces/:workspaceId/members",
          workspaceService,
        },
      );

      await application.register(
        workspaceInvitationRoutes,
        {
          prefix: "/api/workspaces/:workspaceId/invitations",
          workspaceService,
          invitationService,
        },
      );

      await application.register(
        invitationRoutes,
        {
          prefix: "/api/invitations",
          workspaceService,
          invitationService,
        },
      );

      await application.register(
        projectRoutes,
        {
          prefix: "/api/workspaces/:workspaceId/projects",
          repository: projectRepository,
          workspaceService,
        },
      );

      await application.register(
        workManagementRoutes,
        {
          prefix: "/api/workspaces/:workspaceId",
          workspaceService,
          workItemService,
          projectRepository,
          workflowRepository,
          workItemRepository,
          commentRepository,
          workItemHistoryRepository,
          userRepository,
        },
      );

      await application.register(
        gitRoutes,
        {
          prefix: "/api/workspaces/:workspaceId",
          workspaceService,
          gitService,
          webhookMasterSecret: options.webhookMasterSecret,
          isDemoUser: async (userId) => {
            const user = await userRepository.findById(userId);
            return user !== null && isDemoEmail(user.email);
          },
        },
      );

      if (options.webhookMasterSecret) {
        await application.register(
          githubWebhookRoutes,
          {
            prefix: "/api/webhooks/github",
            gitService,
            masterSecret: options.webhookMasterSecret,
          },
        );
      }

      await application.register(
        architectureRoutes,
        {
          prefix: "/api/workspaces/:workspaceId",
          workspaceService,
          architectureService,
        },
      );

      await application.register(
        cicdRoutes,
        {
          prefix: "/api/workspaces/:workspaceId",
          workspaceService,
          cicdService,
        },
      );

      await application.register(
        projectStandingRoutes,
        {
          prefix: "/api/workspaces/:workspaceId",
          workspaceService,
          projectStandingService,
          projectReleasesService,
        },
      );

      if (options.searchRepository) {
        await application.register(searchRoutes, {
          prefix: "/api/workspaces/:workspaceId",
          workspaceService,
          searchRepository: options.searchRepository,
        });
      }

      await application.register(
        traceabilityRoutes,
        {
          prefix: "/api/workspaces/:workspaceId",
          workspaceService,
          workItemRepository,
          itemThreadRepository,
          deploymentRepository,
          releasedCommitRepository,
        },
      );
    },
  );

  return app;
}
