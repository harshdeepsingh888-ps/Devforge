import type { FastifyPluginAsync, FastifyRequest } from "fastify";

import { createWorkspaceTenantGuard } from "../workspaces/plugins/workspace-tenant.plugin.js";
import type { WorkspaceService } from "../workspaces/services/workspace.service.js";
import { requireWorkspaceRole } from "../workspaces/plugins/workspace-tenant.plugin.js";
import { RELEASE_NAME_LIMIT, type ProjectReleasesService } from "./project-releases.service.js";
import {
  CHANGES_LIMIT,
  OVERVIEW_LIMIT,
  PROJECT_NOTE_LIMIT,
  type ProjectStandingService,
} from "./project-standing.service.js";

export interface ProjectStandingRoutesOptions {
  workspaceService: WorkspaceService;
  projectStandingService: ProjectStandingService;
  projectReleasesService: ProjectReleasesService;
}

const text = { type: "string" } as const;
const params = {
  type: "object",
  required: ["workspaceId", "projectId"],
  properties: { workspaceId: text, projectId: text },
} as const;
const NOT_FOUND = { error: "PROJECT_NOT_FOUND", message: "Project not found." };
const standingResponse = {
  type: "object",
  properties: { data: { type: "object", additionalProperties: true } },
} as const;

export const projectStandingRoutes: FastifyPluginAsync<ProjectStandingRoutesOptions> = async (
  app,
  { workspaceService, projectStandingService, projectReleasesService },
) => {
  app.addHook("preHandler", createWorkspaceTenantGuard(workspaceService));

  app.get<{ Params: { workspaceId: string } }>(
    "/overview",
    {
      schema: {
        tags: ["Projects"],
        summary: "See where every project stands",
        description:
          `Every project that is not archived, the one worked on last first: how much is done, when something last happened, how it was left, and the item the work stopped at. At most ${OVERVIEW_LIMIT} are described.`,
        params: { type: "object", required: ["workspaceId"], properties: { workspaceId: text } },
        response: { 200: standingResponse },
      },
    },
    async (request) => ({
      data: await projectStandingService.describeAll(request.params.workspaceId),
    }),
  );

  app.get<{ Params: { workspaceId: string } }>(
    "/waiting",
    {
      schema: {
        tags: ["Projects"],
        summary: "See what waits for you",
        description:
          "Questions on open work that nobody has answered, work in the state In Review, open work of yours or of nobody that is due within about a week or was due before, and, for an admin, proposed decisions, from every project that is not archived. Empty for somebody who can only look.",
        params: { type: "object", required: ["workspaceId"], properties: { workspaceId: text } },
        response: { 200: standingResponse },
      },
    },
    async (request) => ({
      data: await projectStandingService.describeWaiting({
        workspaceId: request.params.workspaceId,
        userId: request.auth!.userId,
        role: request.workspaceContext!.membership.role,
      }),
    }),
  );

  app.get<{ Params: { workspaceId: string; projectId: string } }>(
    "/projects/:projectId/standing",
    {
      schema: {
        tags: ["Projects"],
        summary: "See where a project stands",
        description:
          "What is in progress with its last note and commit, what comes next, what was finished within about a month, what happened last, and the decisions. Only commits that name one of the project's items are known to belong to it.",
        params,
        response: { 200: standingResponse },
      },
    },
    async (request, reply) => {
      const { workspaceId, projectId } = request.params;
      const standing = await projectStandingService.describe(workspaceId, projectId);
      if (!standing) {
        return reply.code(404).send(NOT_FOUND);
      }
      return { data: standing };
    },
  );

  app.get<{
    Params: { workspaceId: string; projectId: string };
    Querystring: { limit: number };
  }>(
    "/projects/:projectId/changes",
    {
      schema: {
        tags: ["Projects"],
        summary: "See what happened in a project",
        description:
          "Changes to items, comments, commits, notes and decisions in one list, newest first. The newest note on the project is not in it: it is part of where the project stands.",
        params,
        querystring: {
          type: "object",
          additionalProperties: false,
          properties: {
            limit: { type: "integer", minimum: 1, maximum: CHANGES_LIMIT, default: 50 },
          },
        },
        response: { 200: standingResponse },
      },
    },
    async (request, reply) => {
      const { workspaceId, projectId } = request.params;
      const changes = await projectStandingService.listChanges(workspaceId, projectId, {
        limit: request.query.limit,
      });
      if (!changes) return reply.code(404).send(NOT_FOUND);
      return { data: changes };
    },
  );

  app.post<{
    Params: { workspaceId: string; projectId: string };
    Body: { content: string };
  }>(
    "/projects/:projectId/notes",
    {
      preHandler: [requireWorkspaceRole("DEVELOPER")],
      schema: {
        tags: ["Projects"],
        summary: "Write down where you stopped",
        description:
          "Adds a note about the whole project and answers with where it stands now. The newest note counts. Notes cannot be changed or removed, only followed by another.",
        params,
        body: {
          type: "object",
          required: ["content"],
          additionalProperties: false,
          properties: {
            content: { type: "string", maxLength: PROJECT_NOTE_LIMIT, pattern: "\\S" },
          },
        },
        response: { 201: standingResponse },
      },
    },
    async (request, reply) => {
      const { workspaceId, projectId } = request.params;
      const isLeft = await projectStandingService.leaveNote({
        workspaceId,
        projectId,
        actorUserId: request.auth!.userId,
        content: request.body.content,
      });
      const standing = isLeft && (await projectStandingService.describe(workspaceId, projectId));
      if (!standing) return reply.code(404).send(NOT_FOUND);
      return reply.code(201).send({ data: standing });
    },
  );

  type ProjectRequest = FastifyRequest<{ Params: { workspaceId: string; projectId: string } }>;
  const viewerOf = ({ params: { workspaceId, projectId }, auth, workspaceContext }: ProjectRequest) => ({
    workspaceId,
    projectId,
    userId: auth!.userId,
    role: workspaceContext!.membership.role,
  });

  app.get<{ Params: { workspaceId: string; projectId: string } }>(
    "/projects/:projectId/releases",
    {
      schema: {
        tags: ["Projects"],
        summary: "See which version had what in it",
        description:
          "The versions somebody released, newest first, each with the items finished for it, and the finished items that are in none yet. Has nothing to do with deployments: those come from the build pipeline.",
        params,
        response: { 200: standingResponse },
      },
    },
    async (request, reply) => {
      const releases = await projectReleasesService.list(viewerOf(request));
      if (!releases) return reply.code(404).send(NOT_FOUND);
      return { data: releases };
    },
  );

  app.get<{ Params: { workspaceId: string }; Querystring: { days: number } }>(
    "/project-releases",
    {
      schema: {
        tags: ["Projects"],
        summary: "See the versions released lately in all projects",
        description: "Newest first, at most 50. What is in one: ask for the releases of its project.",
        params: { type: "object", required: ["workspaceId"], properties: { workspaceId: text } },
        querystring: {
          type: "object",
          additionalProperties: false,
          properties: { days: { type: "integer", minimum: 1, maximum: 365, default: 30 } },
        },
        response: {
          200: {
            type: "object",
            properties: {
              data: { type: "array", items: { type: "object", additionalProperties: true } },
            },
          },
        },
      },
    },
    async (request) => ({
      data: await projectReleasesService.listRecent(
        request.params.workspaceId,
        new Date(Date.now() - request.query.days * 24 * 60 * 60 * 1000),
      ),
    }),
  );

  app.post<{
    Params: { workspaceId: string; projectId: string };
    Body: { name: string };
  }>(
    "/projects/:projectId/releases",
    {
      preHandler: [requireWorkspaceRole("DEVELOPER")],
      schema: {
        tags: ["Projects"],
        summary: "Release a version",
        description:
          "Gives a name to everything that is finished and in no release yet, and answers with all releases. An item opened again and finished once more goes into the next one too.",
        params,
        body: {
          type: "object",
          required: ["name"],
          additionalProperties: false,
          properties: { name: { type: "string", maxLength: RELEASE_NAME_LIMIT, pattern: "\\S" } },
        },
        response: { 201: standingResponse },
      },
    },
    async (request, reply) => {
      const viewer = viewerOf(request);
      const outcome = await projectReleasesService.add({ ...viewer, name: request.body.name });
      if (outcome === "name-taken") {
        return reply.code(409).send({
          error: "RELEASE_NAME_TAKEN",
          message: `There is a release "${request.body.name.trim()}" already.`,
        });
      }
      if (outcome === "nothing-new") {
        return reply.code(409).send({
          error: "NOTHING_TO_RELEASE",
          message: "Everything that is finished is in a release already.",
        });
      }
      const releases = outcome === "added" && (await projectReleasesService.list(viewer));
      if (!releases) return reply.code(404).send(NOT_FOUND);
      return reply.code(201).send({ data: releases });
    },
  );

  app.delete<{ Params: { workspaceId: string; projectId: string; releaseId: string } }>(
    "/projects/:projectId/releases/:releaseId",
    {
      preHandler: [requireWorkspaceRole("DEVELOPER")],
      schema: {
        tags: ["Projects"],
        summary: "Remove a release",
        description:
          "For whoever made it, or an admin. The items stay, and count as not released again.",
        params: {
          type: "object",
          required: ["workspaceId", "projectId", "releaseId"],
          properties: { workspaceId: text, projectId: text, releaseId: text },
        },
        response: { 204: { type: "null" } },
      },
    },
    async (request, reply) => {
      const outcome = await projectReleasesService.remove(
        viewerOf(request),
        request.params.releaseId,
      );
      if (outcome === "not-found") {
        return reply.code(404).send({ error: "RELEASE_NOT_FOUND", message: "Release not found." });
      }
      if (outcome === "not-yours") {
        return reply.code(403).send({
          error: "WORKSPACE_PERMISSION_DENIED",
          message: "Only whoever made this release or an admin can remove it.",
        });
      }
      return reply.code(204).send(null);
    },
  );
};
