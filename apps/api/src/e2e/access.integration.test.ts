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
  minProperties?: number;
  maxProperties?: number;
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
  const fill = async (workspace: string, token: string, label: string) => {
    const at = `/api/workspaces/${workspace}`;
    const add = (url: string, body: unknown) => make(at + url, body, token);
    const project = await add("/projects", { name: `${label} project` });
    const items = `/projects/${project.id}/work-items`;
    const blocker = await add(items, { type: "TASK", title: `${label} blocker` });
    const item = await add(items, { type: "TASK", title: `${label} item` });
    await add(`/work-items/${item.id}/blockers`, { blockerId: blocker.id });
    const comment = await add(`/work-items/${item.id}/comments`, { content: `${label} comment` });
    const decision = await add("/adrs", {
      title: `${label} decision`,
      context: "a",
      decision: "b",
      consequences: "c",
    });
    const spec = await add("/specs", {
      projectId: project.id,
      title: `${label} spec`,
      summary: "a",
      content: "b",
    });
    const team = await add("/teams", { name: `${label} team` });
    const address = `https://github.com/${label.toLowerCase()}/one`;
    const repository = await add("/repositories", {
      name: `${label}/one`,
      externalId: `${label}/one`,
      url: address,
    });
    const commit = await add(`/repositories/${repository.id}/commits`, {
      externalId: randomBytes(20).toString("hex"),
      message: `${label} commit`,
      authorName: "Somebody",
      authorEmail: "somebody@example.test",
      committedAt: "2026-12-31T00:00:00.000Z",
      url: `${address}/commit/1`,
    });
    const pipeline = await add("/pipelines", {
      projectId: project.id,
      name: `${label} pipeline`,
      externalId: label,
    });
    const run = await add(`/pipelines/${pipeline.id}/runs`, {
      commitId: commit.id,
      externalRunId: "1",
      status: "SUCCESS",
    });
    const release = await prisma.projectRelease.create({
      data: { workspaceId: workspace, projectId: project.id, name: `${label} release` },
    });
    const { invitation, ...sent } = await add("/invitations", {
      email: `${label}@example.test`,
      role: "DEVELOPER",
    });
    const read = async (path: string) =>
      JSON.parse((await call("GET", at + path, undefined, token)).text).data[0];
    const { userId } = await read("/members");

    return {
      projectId: project.id,
      workItemId: item.id,
      parentId: blocker.id,
      blockerId: blocker.id,
      commentId: comment.id,
      adrId: decision.id,
      specId: spec.id,
      teamId: team.id,
      releaseId: release.id,
      repoId: repository.id,
      repositoryId: repository.id,
      commitId: commit.id,
      pipelineId: pipeline.id,
      runId: run.id,
      pipelineRunId: run.id,
      invitationId: invitation.id,
      workflowId: (await read("/workflows")).id,
      targetStateId: item.workflowStateId,
      userId,
      assigneeUserId: userId,
      keys: item.key,
      token: sent.token ?? sent.rawToken,
    } as Record<string, string>;
  };
  const known = await fill(workspaceId, ada, "Secret");
  const theirs = await fill(elsewhere, stranger.accessToken, "Own");

  const valueFor = (schema: Schema, name = "", ids = known): unknown => {
    if (ids[name]) return ids[name];
    if (schema.enum) return schema.enum.find((value) => value !== null);
    if (schema.anyOf) return valueFor(schema.anyOf[0]!, name, ids);
    const type = Array.isArray(schema.type) ? schema.type[0] : schema.type;
    if (type === "object") {
      return Object.fromEntries(
        Object.entries(schema.properties ?? {})
          .filter(([key]) => schema.required?.includes(key) || ids[key])
          .slice(0, schema.maxProperties)
          .map(([key, value]) => [key, valueFor(value, key, ids)]),
      );
    }
    if (type === "array") return [valueFor(schema.items ?? {}, name, ids)];
    if (type === "integer" || type === "number") return schema.minimum ?? 1;
    if (type === "boolean") return true;
    if (schema.format === "email" || name === "email") return "somebody@example.test";
    if (/url/i.test(name)) return "https://example.test/one";
    return "something";
  };

  const everything = async (workspace: string, token: string, ids: Record<string, string>) =>
    Promise.all(
      ["", "/project-releases", "/members", "/teams", "/projects", "/adrs", "/repositories", "/invitations", "/workflows"]
        .concat(`/work-items/${ids.workItemId}`, `/work-items/${ids.workItemId}/comments`)
        .concat(`/work-items/${ids.workItemId}/history`, `/work-items/${ids.workItemId}/thread`)
        .concat(`/projects/${ids.projectId}/releases`)
        .concat(`/adrs/${ids.adrId}`, `/specs/${ids.specId}`)
        .concat(`/commits/${ids.commitId}`, `/runs/${ids.runId}`)
        .map(async (path) => {
          const { text } = await call("GET", `/api/workspaces/${workspace}${path}`, undefined, token);
          return text;
        }),
    );
  const before = await everything(workspaceId, ada, known);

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
      const urlIn = (workspace: string, ids = known) =>
        path.replace(/\{(\w+)\}/g, (_, name) =>
          name === "workspaceId" ? workspace : (ids[name] ?? "unknown"),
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

      // Everything their own but for one id, in the address or in the body: with several
      // wrong ones, the first that is looked at would hide that another is not.
      const named = [...path.matchAll(/\{(\w+)\}/g)]
        .map(([, name]) => name!)
        .concat(Object.keys((body as object) ?? {}))
        .filter((name) => known[name]);
      if (path.includes("/members") && !path.includes("/teams")) continue;
      for (const name of named) {
        const ids = { ...theirs, [name]: known[name]! };
        // Without the other optional ids, which could be refused for a reason of their own.
        const ownBody = schema
          ? Object.fromEntries(
              Object.entries(valueFor(schema, "", ids) as object).filter(
                ([key]) => key === name || schema.required?.includes(key),
              ),
            )
          : body;
        checked += 1;
        const { status, text } = await call(
          method,
          urlIn(elsewhere, ids),
          ownBody,
          stranger.accessToken,
        );
        // Taking away a link that is not there succeeds; nothing may have changed, see below.
        const isRefused =
          [400, 403, 404].includes(status) ||
          (status === 409 && text.includes("does not exist")) ||
          (method === "DELETE" && status === 204);
        const isEmptyList = method === "GET" && status === 200 && text.startsWith('{"data":[]');
        if ((!isRefused && !isEmptyList) || /secret/i.test(text)) {
          wrong.push(`one foreign ${name}: ${route} answered ${status} ${text.slice(0, 200)}`);
        }
      }
    }
  }

  assert.deepEqual(wrong, []);
  assert.ok(checked > 200, `Only ${checked} calls were made.`);
  assert.deepEqual(await everything(workspaceId, ada, known), before);
  assert.doesNotMatch((await everything(elsewhere, stranger.accessToken, theirs)).join(), /secret/i);
});
