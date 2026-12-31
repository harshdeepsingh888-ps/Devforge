import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import type { TestContext } from "node:test";

import { buildApp } from "../../app.js";
import { prisma } from "../../infrastructure/database/prisma.js";
import { createAuthenticationModule } from "../auth/auth.module.js";
import { PrismaArchitectureDecisionRepository } from "../architecture/repositories/prisma/prisma-architecture.repository.js";
import { PrismaCommitRepository } from "../git/repositories/prisma/prisma-commit.repository.js";
import { PrismaGitLinkRepository } from "../git/repositories/prisma/prisma-git-link.repository.js";
import { PrismaPullRequestRepository } from "../git/repositories/prisma/prisma-pull-request.repository.js";
import { PrismaRepositoryRepository } from "../git/repositories/prisma/prisma-repository.repository.js";
import { PrismaSearchRepository } from "../search/search.repository.js";
import { PrismaProjectNoteRepository } from "../project-standing/project-note.repository.js";
import { PrismaProjectReleaseRepository } from "../project-standing/project-release.repository.js";
import { PrismaProjectActivityRepository } from "../project-standing/prisma-project-activity.repository.js";
import { PrismaProjectRepository } from "../projects/prisma-project.repository.js";
import { PrismaWorkspaceRepository } from "../workspaces/repositories/prisma/prisma-workspace.repository.js";
import type { WorkspaceRole } from "../workspaces/workspace.types.js";
import { PrismaCommentRepository } from "./repositories/prisma/prisma-comment.repository.js";
import { PrismaWorkItemHistoryRepository } from "./repositories/prisma/prisma-work-item-history.repository.js";
import { PrismaWorkItemRepository } from "./repositories/prisma/prisma-work-item.repository.js";
import { PrismaWorkflowRepository } from "./repositories/prisma/prisma-workflow.repository.js";
import type { PersonSummary } from "./work-management.people.js";
import type { WorkItemHistory } from "./work-management.types.js";

/** One item in the real database, and ways to change it over HTTP. For tests only. */
export async function setupItem(
  t: TestContext,
  options: Partial<Parameters<typeof buildApp>[0]> = {},
) {
  const authentication = createAuthenticationModule({
    accessToken: {
      secret: "a-signing-secret-only-used-by-this-test-file",
      issuer: "devforge",
      audience: "devforge-api",
      expiresInSeconds: 900,
    },
    refreshTokenExpiresInSeconds: 3600,
  });
  const app = buildApp({
    serverOptions: { logger: false },
    authenticationService: authentication.authenticationService,
    accessTokenService: authentication.accessTokenService,
    userRepository: authentication.userRepository,
    workspaceRepository: new PrismaWorkspaceRepository(),
    projectRepository: new PrismaProjectRepository(),
    workItemRepository: new PrismaWorkItemRepository(),
    workflowRepository: new PrismaWorkflowRepository(),
    workItemHistoryRepository: new PrismaWorkItemHistoryRepository(),
    commentRepository: new PrismaCommentRepository(),
    adrRepository: new PrismaArchitectureDecisionRepository(prisma),
    projectActivityRepository: new PrismaProjectActivityRepository(prisma),
    projectNoteRepository: new PrismaProjectNoteRepository(prisma),
    projectReleaseRepository: new PrismaProjectReleaseRepository(prisma),
    repositoryRepository: new PrismaRepositoryRepository(prisma),
    commitRepository: new PrismaCommitRepository(prisma),
    gitLinkRepository: new PrismaGitLinkRepository(prisma),
    pullRequestRepository: new PrismaPullRequestRepository(prisma),
    searchRepository: new PrismaSearchRepository(prisma),
    ...options,
  });

  const { user, accessToken } = (
    await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: {
        email: `edits-${randomBytes(6).toString("hex")}@example.test`,
        password: randomBytes(9).toString("base64url"),
        displayName: "Ada",
      },
    })
  ).json();

  const send = async (method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE", url: string, payload?: object) => {
    const response = await app.inject({
      method,
      url: `/api/workspaces${url}`,
      headers: { authorization: `Bearer ${accessToken}` },
      ...(payload && { payload }),
    });
    return { status: response.statusCode, body: response.body ? response.json() : null };
  };

  const workspace = (await send("POST", "", { name: "Edits" })).body.data;
  t.after(async () => {
    await app.close();
    await prisma.workspace.deleteMany({ where: { id: workspace.id } });
    await prisma.user.deleteMany({ where: { id: user.id } });
  });

  const project = (await send("POST", `/${workspace.id}/projects`, { name: "Shop" }))
    .body.data;
  const created = await send("POST", `/${workspace.id}/projects/${project.id}/work-items`, {
    type: "TASK",
    title: "First title",
    description: "First text",
  });
  assert.equal(created.status, 201);
  const url = `/${workspace.id}/work-items/${created.body.data.id}`;

  return {
    app,
    user: user as { id: string },
    accessToken: accessToken as string,
    workspaceId: workspace.id as string,
    projectId: project.id as string,
    item: created.body.data,
    send,
    /** Makes somebody a member, as accepting an invitation does. */
    join: (userId: string, role: WorkspaceRole) =>
      new PrismaWorkspaceRepository().addMember({ workspaceId: workspace.id, userId, role }),
    save: (changes: object) => send("PATCH", url, changes),
    read: () => prisma.workItem.findUniqueOrThrow({ where: { id: created.body.data.id } }),
    history: async () =>
      (await send("GET", `${url}/history`)).body.data as (WorkItemHistory & {
        fromAssignee: PersonSummary | null;
        toAssignee: PersonSummary | null;
      })[],
  };
}
