import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";

import { prisma } from "../infrastructure/database/prisma.js";
import { PrismaArchitectureLinkRepository } from "../modules/architecture/repositories/prisma/prisma-architecture-link.repository.js";
import { PrismaTechnicalSpecificationRepository } from "../modules/architecture/repositories/prisma/prisma-spec.repository.js";
import { PrismaBuildLogRepository } from "../modules/cicd/repositories/prisma/prisma-build-log.repository.js";
import { PrismaDeploymentRepository } from "../modules/cicd/repositories/prisma/prisma-deployment.repository.js";
import { PrismaPipelineRunRepository } from "../modules/cicd/repositories/prisma/prisma-pipeline-run.repository.js";
import { PrismaPipelineRepository } from "../modules/cicd/repositories/prisma/prisma-pipeline.repository.js";
import { PrismaItemThreadRepository } from "../modules/traceability/prisma-item-thread.repository.js";
import { PrismaReleasedCommitRepository } from "../modules/traceability/prisma-released-commit.repository.js";
import { setupItem } from "../modules/work-management/item.test-support.js";
import { PrismaInvitationRepository } from "../modules/workspaces/repositories/prisma/prisma-invitation.repository.js";
import { PrismaTeamRepository } from "../modules/workspaces/repositories/prisma/prisma-team.repository.js";

/**
 * Calls every route the API documents as somebody who may not. A new route is covered
 * without anybody thinking of it; when it cannot be called with the values made up here,
 * the test fails and says so.
 */

type Method = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

interface Schema {
  type?: string | string[];
  enum?: unknown[];
  anyOf?: Schema[];
  properties?: Record<string, Schema>;
  required?: string[];
  items?: Schema;
  minimum?: number;
  format?: string;
}

interface Operation {
  parameters?: { in: string; name: string; required?: boolean; schema: Schema }[];
  requestBody?: { content: Record<string, { schema: Schema }> };
}

/** Routes that need nobody signed in. Adding one here is a decision, not a chore. */
const OPEN_TO_ALL = new Set([
  "GET /health",
  "GET /ready",
  "POST /api/auth/register",
  "POST /api/auth/login",
  "POST /api/auth/refresh",
]);

test("no route gives or changes anything for somebody who may not", async (t) => {
  const { app, workspaceId, accessToken: ada } = await setupItem(t, {
    teamRepository: new PrismaTeamRepository(prisma),
    invitationRepository: new PrismaInvitationRepository(prisma),
    specRepository: new PrismaTechnicalSpecificationRepository(prisma),
    architectureLinkRepository: new PrismaArchitectureLinkRepository(prisma),
    pipelineRepository: new PrismaPipelineRepository(prisma),
    pipelineRunRepository: new PrismaPipelineRunRepository(prisma),
    buildLogRepository: new PrismaBuildLogRepository(prisma),
    deploymentRepository: new PrismaDeploymentRepository(prisma),
    itemThreadRepository: new PrismaItemThreadRepository(prisma),
    releasedCommitRepository: new PrismaReleasedCommitRepository(prisma),
  });

  let calls = 0;
  const call = async (method: Method, url: string, body?: unknown, token?: string) => {
    calls += 1;
    const { statusCode, body: text } = await app.inject({
      method,
      url,
      // Another address each time, or the rate limit would answer instead.
      remoteAddress: `10.0.${calls >> 8}.${calls & 255}`,
      headers: token ? { authorization: `Bearer ${token}` } : {},
      ...(body !== undefined && { payload: body as object }),
    });
    return { status: statusCode, text };
  };
  const make = async (url: string, body: unknown, token = ada) => {
    const { status, text } = await call("POST", url, body, token);
    assert.ok(status < 300, `POST ${url}: ${status} ${text}`);
    const answer = JSON.parse(text);
    return answer.data ?? answer;
  };
  const person = async (displayName: string) => {
    const email = `access-${randomBytes(6).toString("hex")}@example.test`;
    return make("/api/auth/register", { email, password: randomBytes(9).toString("hex"), displayName });
  };

  const [stranger, viewer] = [await person("Stranger"), await person("Viewer")];
  const elsewhere = (await make("/api/workspaces", { name: "Elsewhere" }, stranger.accessToken)).id;
  t.after(async () => {
    await prisma.workspace.deleteMany({ where: { id: elsewhere } });
    await prisma.user.deleteMany({ where: { id: { in: [stranger.user.id, viewer.user.id] } } });
  });
  const w = `/api/workspaces/${workspaceId}`;
  await make(`${w}/members`, { userId: viewer.user.id, role: "VIEWER" });

  const unknown = await call("POST", `${w}/members`, { userId: "nobody", role: "VIEWER" }, ada);
  assert.deepEqual([unknown.status, JSON.parse(unknown.text).error], [404, "USER_NOT_FOUND"]);

  // One of everything, so that a wrong answer has something to show.
  const project = await make(`${w}/projects`, { name: "Secret project" });
  const items = `${w}/projects/${project.id}/work-items`;
  const blocker = await make(items, { type: "TASK", title: "Secret blocker" });
  const item = await make(items, { type: "TASK", title: "Secret item" });
  await make(`${w}/work-items/${item.id}/blockers`, { blockerId: blocker.id });
  const comment = await make(`${w}/work-items/${item.id}/comments`, { content: "Secret comment" });
  const text = { title: "Secret decision", context: "a", decision: "b", consequences: "c" };
  const decision = await make(`${w}/adrs`, text);
  const spec = await make(`${w}/specs`, {
    projectId: project.id,
    title: "Secret spec",
    summary: "a",
    content: "b",
  });
  const team = await make(`${w}/teams`, { name: "Secret team" });
  const repository = await make(`${w}/repositories`, {
    name: "secret/one",
    externalId: "secret/one",
    url: "https://github.com/secret/one",
  });
  const commit = await make(`${w}/repositories/${repository.id}/commits`, {
    externalId: randomBytes(20).toString("hex"),
    message: "Secret commit",
    authorName: "Ada",
    authorEmail: "ada@example.test",
    committedAt: "2026-12-31T00:00:00.000Z",
    url: "https://github.com/secret/one/commit/1",
  });
  const pipeline = await make(`${w}/pipelines`, {
    projectId: project.id,
    name: "Secret pipeline",
    externalId: "secret",
  });
  const run = await make(`${w}/pipelines/${pipeline.id}/runs`, {
    commitId: commit.id,
    externalRunId: "1",
    status: "SUCCESS",
  });
  const { invitation, ...sent } = await make(`${w}/invitations`, {
    email: "secret@example.test",
    role: "DEVELOPER",
  });
  const flow = JSON.parse((await call("GET", `${w}/workflows`, undefined, ada)).text).data[0];
  const { userId } = JSON.parse((await call("GET", `${w}/members`, undefined, ada)).text).data[0];

  const known: Record<string, string> = {
    projectId: project.id,
    workItemId: item.id,
    parentId: blocker.id,
    blockerId: blocker.id,
    commentId: comment.id,
    adrId: decision.id,
    specId: spec.id,
    teamId: team.id,
    repoId: repository.id,
    repositoryId: repository.id,
    commitId: commit.id,
    pipelineId: pipeline.id,
    runId: run.id,
    pipelineRunId: run.id,
    invitationId: invitation.id,
    workflowId: flow.id,
    targetStateId: item.workflowStateId,
    userId,
    assigneeUserId: userId,
    keys: item.key,
    token: sent.token ?? sent.rawToken,
  };

  const valueFor = (schema: Schema, name = ""): unknown => {
    if (known[name]) return known[name];
    if (schema.enum) return schema.enum.find((value) => value !== null);
    if (schema.anyOf) return valueFor(schema.anyOf[0]!, name);
    const type = Array.isArray(schema.type) ? schema.type[0] : schema.type;
    if (type === "object") {
      return Object.fromEntries(
        Object.entries(schema.properties ?? {})
          .filter(([key]) => schema.required?.includes(key) || known[key])
          .map(([key, value]) => [key, valueFor(value, key)]),
      );
    }
    if (type === "array") return [valueFor(schema.items ?? {}, name)];
    if (type === "integer" || type === "number") return schema.minimum ?? 1;
    if (type === "boolean") return true;
    if (schema.format === "email" || name === "email") return "somebody@example.test";
    if (/url/i.test(name)) return "https://example.test/one";
    return "something";
  };

  const everything = async () =>
    Promise.all(
      ["", "/members", "/teams", "/projects", "/adrs", "/repositories", "/invitations"]
        .concat(`/work-items/${item.id}`, `/work-items/${item.id}/comments`)
        .concat(`/work-items/${item.id}/history`, `/adrs/${decision.id}`, `/specs/${spec.id}`)
        .concat(`/commits/${commit.id}`, `/runs/${run.id}`)
        .map((path) => call("GET", w + path, undefined, ada).then((answer) => answer.text)),
    );
  const before = await everything();

  const wrong: string[] = [];
  let checked = 0;
  const { paths } = app.swagger() as { paths: Record<string, Record<string, Operation>> };
  for (const [path, operations] of Object.entries(paths)) {
    for (const [verb, operation] of Object.entries(operations)) {
      const method = verb.toUpperCase() as Method;
      const route = `${method} ${path}`;
      if (OPEN_TO_ALL.has(route)) continue;

      const query = (operation.parameters ?? [])
        .filter(({ in: place, name, required }) => place === "query" && (required || known[name]))
        .map(({ name, schema }) => `${name}=${encodeURIComponent(String(valueFor(schema, name)))}`);
      const urlIn = (workspace: string) =>
        path.replace(/\{(\w+)\}/g, (_, name) =>
          name === "workspaceId" ? workspace : (known[name] ?? "unknown"),
        ) + (query.length > 0 ? `?${query.join("&")}` : "");
      const schema = operation.requestBody?.content["application/json"]?.schema;
      const body = schema ? valueFor(schema) : method === "GET" || method === "DELETE" ? undefined : {};

      const expect = async (who: string, workspace: string, token: string | undefined, codes: number[]) => {
        checked += 1;
        const { status, text } = await call(method, urlIn(workspace), body, token);
        // In their own workspace, an empty list says nothing about anybody.
        const isEmptyList =
          workspace === elsewhere && method === "GET" && status === 200 && text.startsWith('{"data":[]');
        if ((!codes.includes(status) && !isEmptyList) || /secret/i.test(text)) {
          wrong.push(`${who}: ${route} answered ${status} ${text.slice(0, 200)}`);
        }
      };

      await expect("nobody", workspaceId, undefined, [401]);
      if (!path.includes("{workspaceId}")) continue;

      await expect("a stranger", workspaceId, stranger.accessToken, [403, 404]);
      if (method !== "GET") await expect("a viewer", workspaceId, viewer.accessToken, [403, 404]);

      // People are added by their id, which is no secret between those who work together.
      const namesSomething =
        /\{(?!workspaceId)/.test(path) || Object.keys((body as object) ?? {}).some((key) => known[key]);
      if (namesSomething && !path.includes("/members")) {
        await expect("a stranger at home, with ids from here", elsewhere, stranger.accessToken, [
          400, 403, 404, 409,
        ]);
      }
    }
  }

  assert.deepEqual(wrong, []);
  assert.ok(checked > 200, `Only ${checked} calls were made.`);
  assert.deepEqual(await everything(), before);
});
