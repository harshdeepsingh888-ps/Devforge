import type { FastifyPluginAsync } from "fastify";
import {
  createWorkspaceTenantGuard,
  requireWorkspaceRole,
} from "../../workspaces/plugins/workspace-tenant.plugin.js";
import type { WorkspaceService } from "../../workspaces/services/workspace.service.js";
import { handleGitError } from "../git.error-mapper.js";
import {
  GithubUnavailableError,
  RepositoryNotFoundError,
} from "../git.errors.js";
import {
  createRepositorySchema,
  fetchMissedCommitsSchema,
  getCommitTraceSchema,
  getRepositoryWebhookSchema,
  ingestCommitSchema,
  linkCommitToAdrSchema,
  linkCommitToWorkItemSchema,
  listRepositoriesSchema,
  removeRepositorySchema,
  updateRepositorySchema,
} from "../git.schemas.js";
import type { GitProvider } from "../git.types.js";
import type { GitService } from "../services/git.service.js";
import { deriveWebhookSecret } from "../webhooks/github-signature.js";

export interface GitRoutesOptions {
  workspaceService: WorkspaceService;
  gitService: GitService;
  /** Unset when the server has no webhooks; then there is nothing to show. */
  webhookMasterSecret?: string | undefined;
  /**
   * Demo accounts belong to anonymous visitors, so they do not get a secret that
   * lets them send large amounts of data.
   */
  isDemoUser?: ((userId: string) => Promise<boolean>) | undefined;
}

export const gitRoutes: FastifyPluginAsync<GitRoutesOptions> = async (
  app,
  options,
) => {
  const { workspaceService, gitService, webhookMasterSecret, isDemoUser } =
    options;

  const requireWorkspaceMember = createWorkspaceTenantGuard(workspaceService);
  app.addHook("preHandler", requireWorkspaceMember);

  // Most writes require DEVELOPER or higher; reads are open to every workspace member.
  // Which repositories the workspace listens to is for ADMIN and OWNER.
  const requireDeveloper = requireWorkspaceRole("DEVELOPER");

  // 1. Create Repository
  app.post<{
    Params: { workspaceId: string };
    Body: {
      name: string;
      provider?: GitProvider;
      externalId: string;
      url: string;
      projectId?: string | null;
    };
  }>(
    "/repositories",
    { schema: createRepositorySchema, preHandler: [requireWorkspaceRole("ADMIN")] },
    async (request, reply) => {
      const { workspaceId } = request.params;
      try {
        const repo = await gitService.createRepository({
          workspaceId,
          name: request.body.name,
          provider: request.body.provider ?? "GITHUB",
          externalId: request.body.externalId,
          url: request.body.url,
          projectId: request.body.projectId,
        });

        return reply.code(201).send({ data: repo });
      } catch (error) {
        return handleGitError(error, reply);
      }
    },
  );

  app.get<{ Params: { workspaceId: string } }>(
    "/repositories",
    { schema: listRepositoriesSchema },
    async (request, reply) => {
      const [repositories, isDemo] = await Promise.all([
        gitService.listRepositories(request.params.workspaceId),
        isDemoUser?.(request.auth!.userId),
      ]);
      return reply.code(200).send({
        data: {
          repositories,
          canConnect: webhookMasterSecret !== undefined && !isDemo,
        },
      });
    },
  );

  // Only while it has no commits, which is what a mistyped name leaves behind.
  app.delete<{ Params: { workspaceId: string; repoId: string } }>(
    "/repositories/:repoId",
    {
      schema: removeRepositorySchema,
      preHandler: [requireWorkspaceRole("ADMIN")],
    },
    async (request, reply) => {
      const { workspaceId, repoId } = request.params;
      try {
        await gitService.removeRepository(workspaceId, repoId);
        return reply.code(204).send();
      } catch (error) {
        return handleGitError(error, reply);
      }
    },
  );

  app.patch<{
    Params: { workspaceId: string; repoId: string };
    Body: { movesItems?: boolean; projectId?: string | null };
  }>(
    "/repositories/:repoId",
    {
      schema: updateRepositorySchema,
      preHandler: [requireWorkspaceRole("ADMIN")],
    },
    async (request, reply) => {
      const { workspaceId, repoId } = request.params;
      const { movesItems, projectId } = request.body;
      try {
        // Only what was sent: choosing a project must not switch the other one off.
        if (projectId !== undefined) {
          await gitService.setProject(workspaceId, repoId, projectId);
        }
        if (movesItems !== undefined) {
          await gitService.setMovesItems(
            workspaceId,
            repoId,
            movesItems ? request.auth!.userId : null,
          );
        }
        return reply.code(204).send();
      } catch (error) {
        return handleGitError(error, reply);
      }
    },
  );

  app.post<{ Params: { workspaceId: string; repoId: string } }>(
    "/repositories/:repoId/missed-commits",
    { schema: fetchMissedCommitsSchema, preHandler: [requireDeveloper] },
    async (request, reply) => {
      const { workspaceId, repoId } = request.params;
      try {
        return reply.code(200).send({
          data: await gitService.fetchMissedCommits(workspaceId, repoId),
        });
      } catch (error) {
        if (error instanceof GithubUnavailableError) {
          request.log.warn({ err: error }, "Could not ask GitHub for commits");
        }
        return handleGitError(error, reply);
      }
    },
  );

  // What to enter in the repository's webhook settings on GitHub. Whoever holds
  // the secret can report commits, so it is for ADMIN and OWNER.
  if (webhookMasterSecret) {
    app.get<{
      Params: { workspaceId: string; repoId: string };
    }>(
      "/repositories/:repoId/webhook",
      {
        schema: getRepositoryWebhookSchema,
        preHandler: [requireWorkspaceRole("ADMIN")],
      },
      async (request, reply) => {
        const { workspaceId, repoId } = request.params;
        if (await isDemoUser?.(request.auth!.userId)) {
          return reply.code(403).send({
            message: "Connecting a repository is not available in the demo.",
            error: "Forbidden",
            statusCode: 403,
          });
        }

        const repository = await gitService.findRepositoryById(
          workspaceId,
          repoId,
        );
        if (!repository) {
          return handleGitError(new RepositoryNotFoundError(), reply);
        }

        return reply
          .code(200)
          .header("cache-control", "no-store")
          .send({
            data: {
              path: `/api/webhooks/github/${repository.id}`,
              secret: deriveWebhookSecret(webhookMasterSecret, repository.id),
            },
          });
      },
    );
  }

  // 2. Ingest Commit
  app.post<{
    Params: { workspaceId: string; repoId: string };
    Body: {
      externalId: string;
      message: string;
      authorName: string;
      authorEmail: string;
      committedAt: string;
      url: string;
    };
  }>(
    "/repositories/:repoId/commits",
    { schema: ingestCommitSchema, preHandler: [requireDeveloper] },
    async (request, reply) => {
      const { workspaceId, repoId } = request.params;
      try {
        const commit = await gitService.ingestCommit({
          workspaceId,
          repositoryId: repoId,
          externalId: request.body.externalId,
          message: request.body.message,
          authorName: request.body.authorName,
          authorEmail: request.body.authorEmail,
          committedAt: request.body.committedAt,
          url: request.body.url,
        });

        return reply.code(201).send({ data: commit });
      } catch (error) {
        return handleGitError(error, reply);
      }
    },
  );

  // 3. Get Commit Trace
  app.get<{
    Params: { workspaceId: string; commitId: string };
  }>(
    "/commits/:commitId",
    { schema: getCommitTraceSchema },
    async (request, reply) => {
      const { workspaceId, commitId } = request.params;
      try {
        const trace = await gitService.getCommitTrace(commitId, workspaceId);
        return reply.code(200).send({ data: trace });
      } catch (error) {
        return handleGitError(error, reply);
      }
    },
  );

  // 4. Link Commit to WorkItem
  app.post<{
    Params: { workspaceId: string; commitId: string };
    Body: { workItemId: string };
  }>(
    "/commits/:commitId/link/work-items",
    { schema: linkCommitToWorkItemSchema, preHandler: [requireDeveloper] },
    async (request, reply) => {
      const { workspaceId, commitId } = request.params;
      try {
        const link = await gitService.linkCommitToWorkItem(
          commitId,
          request.body.workItemId,
          workspaceId,
        );
        return reply.code(201).send({ data: link });
      } catch (error) {
        return handleGitError(error, reply);
      }
    },
  );

  // 5. Link Commit to ADR
  app.post<{
    Params: { workspaceId: string; commitId: string };
    Body: { adrId: string };
  }>(
    "/commits/:commitId/link/adrs",
    { schema: linkCommitToAdrSchema, preHandler: [requireDeveloper] },
    async (request, reply) => {
      const { workspaceId, commitId } = request.params;
      try {
        const link = await gitService.linkCommitToAdr(
          commitId,
          request.body.adrId,
          workspaceId,
        );
        return reply.code(201).send({ data: link });
      } catch (error) {
        return handleGitError(error, reply);
      }
    },
  );
};
