import type { FastifyPluginAsync } from "fastify";

import type { GitService } from "../services/git.service.js";
import {
  GithubPayloadError,
  isAboutRepository,
  isDefaultBranchPush,
  parseGithubPayload,
  readPullRequest,
  readPushedCommits,
} from "../webhooks/github-payload.js";
import {
  deriveWebhookSecret,
  isValidGithubSignature,
} from "../webhooks/github-signature.js";

/**
 * Far above the API's usual limit, because a push lists every commit with the
 * files it touched. GitHub sends up to 25 MB; this server is too small to hold
 * that for a caller who has not proven anything yet, and 2 MB is a very big push.
 */
export const GITHUB_WEBHOOK_BODY_LIMIT_BYTES = 2 * 1024 * 1024;

/** Lower than the API's usual limit, because each request may be so much larger. */
export const GITHUB_WEBHOOK_MAX_PER_MINUTE = 30;

export interface GithubWebhookRoutesOptions {
  gitService: GitService;
  masterSecret: string;
}

/**
 * Where GitHub reports pushes and pull requests. There is no signed-in user here: the signature,
 * made with the secret of this one repository, is what proves the sender.
 */
export const githubWebhookRoutes: FastifyPluginAsync<
  GithubWebhookRoutesOptions
> = async (app, { gitService, masterSecret }) => {
  // The signature covers the exact bytes, so keep them. This only applies to the
  // routes in this plugin.
  app.removeAllContentTypeParsers();
  app.addContentTypeParser(
    "application/json",
    { parseAs: "buffer" },
    (_request, body, done) => done(null, body),
  );

  app.post<{ Params: { repositoryId: string } }>(
    "/:repositoryId",
    {
      bodyLimit: GITHUB_WEBHOOK_BODY_LIMIT_BYTES,
      // Counted before the body is read. Needs the rate-limit plugin in an
      // enclosing scope, which app.ts registers first.
      config: {
        rateLimit: {
          max: GITHUB_WEBHOOK_MAX_PER_MINUTE,
          timeWindow: "1 minute",
        },
      },
      schema: {
        tags: ["Git"],
        summary: "Receive a GitHub webhook delivery",
        description:
          "Called by GitHub, and authenticated by the X-Hub-Signature-256 header. Records the commits of a push and links them to the work items their messages name. Where an admin switched it on, it also moves those items. A pull request is stored with its state and shown on the items it names, and moves nothing.",
        security: [],
      },
    },
    async (request, reply) => {
      const { repositoryId } = request.params;
      const body = Buffer.isBuffer(request.body)
        ? request.body
        : Buffer.alloc(0);

      // Before anything else, the database included. An unknown repository gets
      // the same answer, as nobody can sign for one.
      if (
        !isValidGithubSignature(
          deriveWebhookSecret(masterSecret, repositoryId),
          body,
          request.headers["x-hub-signature-256"],
        )
      ) {
        return reply.code(401).send({
          error: "INVALID_SIGNATURE",
          message: "The webhook signature is missing or wrong.",
        });
      }

      const repository =
        await gitService.findRepositoryForWebhook(repositoryId);
      if (!repository) {
        return reply.code(404).send({
          error: "REPOSITORY_NOT_FOUND",
          message: "This repository is no longer connected.",
        });
      }

      const event = request.headers["x-github-event"];

      try {
        const payload = parseGithubPayload(body);

        if (event !== "push" && event !== "pull_request" && event !== "ping") {
          return reply.code(202).send({ data: { handled: false } });
        }

        if (!isAboutRepository(payload, repository)) {
          return reply.code(422).send({
            error: "REPOSITORY_MISMATCH",
            message:
              "This webhook belongs to a different repository than the one connected here.",
          });
        }

        await gitService.recordDelivery(repository.id);

        if (event === "ping") {
          return reply.code(200).send({ data: { handled: true } });
        }

        if (event === "pull_request") {
          // Whatever happened to it, the delivery tells all of it as it is now.
          const isNews = await gitService.recordPullRequest(
            repository,
            readPullRequest(payload.pull_request),
          );
          return reply.code(200).send({ data: { handled: isNews } });
        }

        const result = await gitService.recordPush(
          repository,
          readPushedCommits(payload),
          { isDefaultBranch: isDefaultBranchPush(payload) },
        );
        return reply.code(200).send({ data: { handled: true, ...result } });
      } catch (error) {
        if (error instanceof GithubPayloadError) {
          return reply
            .code(400)
            .send({ error: "INVALID_PAYLOAD", message: error.message });
        }
        throw error;
      }
    },
  );
};
