import { buildApp } from "./app.js";
import { createAuthenticationModule } from "./modules/auth/auth.module.js";
import { env, getAuthenticationConfiguration } from "./config/env.js";
import { trustedProxies } from "./config/trust-proxy.js";
import { prisma } from "./infrastructure/database/prisma.js";
import { PrismaWorkspaceRepository } from "./modules/workspaces/repositories/prisma/prisma-workspace.repository.js";
import { PrismaProjectRepository } from "./modules/projects/prisma-project.repository.js";
import { PrismaWorkItemRepository } from "./modules/work-management/repositories/prisma/prisma-work-item.repository.js";
import { PrismaWorkflowRepository } from "./modules/work-management/repositories/prisma/prisma-workflow.repository.js";
import { PrismaCommentRepository } from "./modules/work-management/repositories/prisma/prisma-comment.repository.js";
import { PrismaWorkItemHistoryRepository } from "./modules/work-management/repositories/prisma/prisma-work-item-history.repository.js";
import { PrismaRepositoryRepository } from "./modules/git/repositories/prisma/prisma-repository.repository.js";
import { PrismaCommitRepository } from "./modules/git/repositories/prisma/prisma-commit.repository.js";
import { PrismaGitLinkRepository } from "./modules/git/repositories/prisma/prisma-git-link.repository.js";
import { PrismaPullRequestRepository } from "./modules/git/repositories/prisma/prisma-pull-request.repository.js";
import { GithubCommitSource } from "./modules/git/github/github-commit-source.js";
import { PrismaArchitectureDecisionRepository } from "./modules/architecture/repositories/prisma/prisma-architecture.repository.js";
import { PrismaTechnicalSpecificationRepository } from "./modules/architecture/repositories/prisma/prisma-spec.repository.js";
import { PrismaArchitectureLinkRepository } from "./modules/architecture/repositories/prisma/prisma-architecture-link.repository.js";
import { PrismaPipelineRepository } from "./modules/cicd/repositories/prisma/prisma-pipeline.repository.js";
import { PrismaPipelineRunRepository } from "./modules/cicd/repositories/prisma/prisma-pipeline-run.repository.js";
import { PrismaBuildLogRepository } from "./modules/cicd/repositories/prisma/prisma-build-log.repository.js";
import { PrismaDeploymentRepository } from "./modules/cicd/repositories/prisma/prisma-deployment.repository.js";
import { PrismaSearchRepository } from "./modules/search/search.repository.js";
import { PrismaProjectNoteRepository } from "./modules/project-standing/project-note.repository.js";
import { PrismaProjectReleaseRepository } from "./modules/project-standing/project-release.repository.js";
import { PrismaProjectActivityRepository } from "./modules/project-standing/prisma-project-activity.repository.js";
import { PrismaItemThreadRepository } from "./modules/traceability/prisma-item-thread.repository.js";
import { PrismaReleasedCommitRepository } from "./modules/traceability/prisma-released-commit.repository.js";
import { AccessKeyService } from "./modules/access-keys/access-key.service.js";
import { PrismaAccessKeyRepository } from "./modules/access-keys/prisma-access-key.repository.js";
import { ConnectionService } from "./modules/connections/connection.service.js";
import { PrismaConnectionRepository } from "./modules/connections/prisma-connection.repository.js";
import { AccountService } from "./modules/account/account.service.js";
import { PrismaAccountRepository } from "./modules/account/prisma-account.repository.js";
import { DemoService, isDemoEmail } from "./modules/demo/demo.service.js";
import { PrismaDemoRepository } from "./modules/demo/prisma-demo.repository.js";
import { Argon2PasswordService } from "./modules/auth/services/password.service.js";
import { WorkItemService } from "./modules/work-management/services/work-item.service.js";
import { WorkspaceService } from "./modules/workspaces/services/workspace.service.js";

const authenticationConfiguration = getAuthenticationConfiguration();
const authenticationModule = createAuthenticationModule(
  authenticationConfiguration,
);

import { PrismaTeamRepository } from "./modules/workspaces/repositories/prisma/prisma-team.repository.js";
import { PrismaInvitationRepository } from "./modules/workspaces/repositories/prisma/prisma-invitation.repository.js";

const workspaceRepository = new PrismaWorkspaceRepository();
const teamRepository = new PrismaTeamRepository(prisma);
const invitationRepository = new PrismaInvitationRepository(prisma);
const projectRepository = new PrismaProjectRepository();
const workItemRepository = new PrismaWorkItemRepository();
const workflowRepository = new PrismaWorkflowRepository();
const commentRepository = new PrismaCommentRepository();
const workItemHistoryRepository = new PrismaWorkItemHistoryRepository();
const repositoryRepository = new PrismaRepositoryRepository(prisma);
const commitRepository = new PrismaCommitRepository(prisma);
const gitLinkRepository = new PrismaGitLinkRepository(prisma);
const pullRequestRepository = new PrismaPullRequestRepository(prisma);
const adrRepository = new PrismaArchitectureDecisionRepository(prisma);
const specRepository = new PrismaTechnicalSpecificationRepository(prisma);
const architectureLinkRepository = new PrismaArchitectureLinkRepository(prisma);
const pipelineRepository = new PrismaPipelineRepository(prisma);
const pipelineRunRepository = new PrismaPipelineRunRepository(prisma);
const buildLogRepository = new PrismaBuildLogRepository(prisma);
const deploymentRepository = new PrismaDeploymentRepository(prisma);

// "Try the demo". Built only when DEMO_ENABLED=true, so it can be switched off
// without a deploy of new code.
const demoService = env.demo.enabled
  ? new DemoService({
      users: authenticationModule.userRepository,
      passwords: new Argon2PasswordService(),
      authentication: authenticationModule.authenticationService,
      workspaceService: new WorkspaceService(workspaceRepository),
      workspaceRepository,
      projects: projectRepository,
      workItems: new WorkItemService(
        workItemRepository,
        workflowRepository,
        workspaceRepository,
        projectRepository,
        teamRepository,
        commentRepository,
        workItemHistoryRepository,
      ),
      workflows: workflowRepository,
      delivery: {
        adrs: adrRepository,
        architectureLinks: architectureLinkRepository,
        repositories: repositoryRepository,
        commits: commitRepository,
        gitLinks: gitLinkRepository,
        pullRequests: pullRequestRepository,
        pipelines: pipelineRepository,
        runs: pipelineRunRepository,
        deployments: deploymentRepository,
      },
      demoRepository: new PrismaDemoRepository(),
    })
  : undefined;

const app = buildApp({
  // Without this every client behind a host's proxy shares the proxy's address,
  // and so one rate-limit bucket. See config/trust-proxy.ts before changing it.
  serverOptions: { trustProxy: trustedProxies(env.trustProxy) },
  webAssets: env.webDistDir ? { directory: env.webDistDir } : undefined,
  logClientAddress: env.logClientAddress,
  // Makes GET /ready answer 503 when the database stops answering. Do not drop
  // this: without it /ready would report ready regardless of the database.
  readinessCheck: async () => {
    await prisma.$queryRaw`SELECT 1`;
  },
  authenticationService: authenticationModule.authenticationService,
  accountService: new AccountService({
    accounts: new PrismaAccountRepository(prisma),
    passwords: new Argon2PasswordService(),
    isDemoEmail,
  }),
  accessKeyService: new AccessKeyService({
    keys: new PrismaAccessKeyRepository(prisma),
    users: authenticationModule.userRepository,
    isDemoEmail,
  }),
  connectionService: env.publicOrigin
    ? new ConnectionService({
        connections: new PrismaConnectionRepository(prisma),
        users: authenticationModule.userRepository,
        isDemoEmail,
        // Only ever used through a one-way derivation, see connections/tokens.ts.
        masterSecret: authenticationConfiguration.accessToken.secret,
        origin: env.publicOrigin,
      })
    : undefined,
  demoService,
  accessTokenService: authenticationModule.accessTokenService,
  // Only ever used through a one-way derivation, see webhooks/github-signature.ts.
  webhookMasterSecret: authenticationConfiguration.accessToken.secret,
  workspaceRepository,
  teamRepository,
  userRepository: authenticationModule.userRepository,
  invitationRepository,
  projectRepository,
  workItemRepository,
  workflowRepository,
  commentRepository,
  workItemHistoryRepository,
  repositoryRepository,
  commitRepository,
  gitLinkRepository,
  pullRequestRepository,
  commitSource: new GithubCommitSource(),
  adrRepository,
  specRepository,
  architectureLinkRepository,
  pipelineRepository,
  pipelineRunRepository,
  buildLogRepository,
  deploymentRepository,
  itemThreadRepository: new PrismaItemThreadRepository(prisma),
  projectActivityRepository: new PrismaProjectActivityRepository(prisma),
  projectNoteRepository: new PrismaProjectNoteRepository(prisma),
  projectReleaseRepository: new PrismaProjectReleaseRepository(prisma),
  releasedCommitRepository: new PrismaReleasedCommitRepository(prisma),
  searchRepository: new PrismaSearchRepository(prisma),
});

async function startServer(): Promise<void> {
  try {
    await app.listen({
      port: env.port,
      host: env.host,
    });
    app.log.info(env.demo.message);
  } catch (error) {
    app.log.error(error);
    process.exit(1);
  }

  void fetchMissedCommits();
}

/**
 * A host that puts idle servers to sleep misses the push that wakes this one, so
 * every start catches up. It runs beside the requests and may fail. The database
 * may be waking up as well, hence the second try.
 */
async function fetchMissedCommits(isSecondTry = false): Promise<void> {
  try {
    await app.gitService.fetchMissedCommitsEverywhere((repositoryId, result) => {
      if (result instanceof Error) {
        app.log.warn({ repositoryId, err: result }, "Missed commits not fetched");
      } else {
        app.log.info({ repositoryId, ...result }, "Missed commits fetched");
      }
    });
  } catch (error) {
    app.log.warn(error, "Missed commits not fetched");
    if (!isSecondTry) {
      setTimeout(() => void fetchMissedCommits(true), 30_000).unref();
    }
  }
}

async function shutdown(signal: string): Promise<void> {
  app.log.info({ signal }, "Shutting down DevForge API");

  try {
    await app.close();
    process.exit(0);
  } catch (error) {
    app.log.error(error);
    process.exit(1);
  }
}

process.on("SIGINT", () => {
  void shutdown("SIGINT");
});

process.on("SIGTERM", () => {
  void shutdown("SIGTERM");
});

void startServer();
