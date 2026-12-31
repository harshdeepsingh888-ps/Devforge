import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";

import { prisma } from "../../infrastructure/database/prisma.js";
import { setupItem } from "../work-management/item.test-support.js";
import { isAskedOf, type Waiting } from "./waiting.service.js";

const inDays = (days: number) =>
  new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

test("what waits for somebody comes from every project in use", async (t) => {
  const { app, send, user, workspaceId, projectId, item } = await setupItem(t);
  const post = async (path: string, body: object = {}) => {
    const answer = await send("POST", `/${workspaceId}${path}`, body);
    assert.ok(answer.status < 300, JSON.stringify(answer.body));
    return answer.body.data;
  };
  const waiting = async (): Promise<Waiting> => {
    const { status, body } = await send("GET", `/${workspaceId}/waiting`);
    assert.equal(status, 200);
    return body.data;
  };
  assert.deepEqual(await waiting(), { questions: [], reviews: [], dated: [], decisions: [] });

  await post(`/workflows/${item.workflowId}/review-state`);
  const states = await prisma.workflowState.findMany({ where: { workflowId: item.workflowId } });
  const blog = await post("/projects", { name: "Blog" });
  const old = await post("/projects", { name: "Old" });
  const add = async (inProject: string, title: string, fields: object = {}, ...path: string[]) => {
    const made = await post(`/projects/${inProject}/work-items`, { type: "TASK", title, ...fields });
    for (const name of path) {
      await post(`/work-items/${made.id}/transition`, {
        targetStateId: states.find((state) => state.name === name)!.id,
      });
    }
    return made.id as string;
  };
  const decide = (title: string, inProject?: string) =>
    post("/adrs", { title, context: "c", decision: "d", consequences: "e", ...(inProject && { projectId: inProject }) });

  const { accessToken, user: bo } = (
    await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: {
        email: `edits-${randomBytes(6).toString("hex")}@example.test`,
        password: randomBytes(9).toString("base64url"),
        displayName: "Bo",
      },
    })
  ).json();
  t.after(() => prisma.user.deleteMany({ where: { id: bo.id } }));
  await prisma.workspaceMember.create({ data: { workspaceId, userId: bo.id, role: "DEVELOPER" } });

  await add(projectId, "Late", { dueDate: "2020-01-05" });
  await add(blog.id, "This week, mine", { dueDate: inDays(3), assigneeUserId: user.id });
  await add(blog.id, "This week, Bo's", { dueDate: inDays(3), assigneeUserId: bo.id });
  await add(blog.id, "Next month", { dueDate: inDays(30) });
  await add(blog.id, "Finished late", { dueDate: "2020-01-05" }, "In Progress", "Done");
  await add(blog.id, "Bo's work", { assigneeUserId: bo.id, dueDate: "2020-01-05" }, "In Progress", "In Review");
  // Only now: a viewer is given no work, but keeps what they have.
  await prisma.workspaceMember.updateMany({ where: { workspaceId, userId: bo.id }, data: { role: "VIEWER" } });
  await add(blog.id, "An idea", { isIdea: true });
  await add(old.id, "In an archived project", { dueDate: "2020-01-05" });
  await decide("For all");
  await decide("For the blog", blog.id);
  await decide("For the old one", old.id);
  const settled = await decide("Settled");
  await post(`/adrs/${settled.id}/reject`);
  assert.equal((await send("PATCH", `/${workspaceId}/projects/${old.id}/status`, { status: "ARCHIVED" })).status, 200);

  const found = await waiting();
  assert.deepEqual(found.dated.map(({ title }) => title), ["Late", "This week, mine"]);
  assert.deepEqual(found.reviews.map(({ title, assignee }) => [title, assignee]), [["Bo's work", "Bo"]]);
  assert.deepEqual(found.decisions.map(({ title, project }) => [title, project?.name]), [
    ["For the blog", "Blog"],
    ["For all", undefined],
  ]);
  assert.deepEqual(found.dated[1]!.project, { id: blog.id, name: "Blog" });
  assert.doesNotMatch(JSON.stringify(found), /@example/);

  // Bo may only look at first. Afterwards the work given to Bo is there, and mine is not.
  const asBo = async () =>
    (
      await app.inject({
        url: `/api/workspaces/${workspaceId}/waiting`,
        headers: { authorization: `Bearer ${accessToken}` },
      })
    ).json();
  assert.deepEqual((await asBo()).data, { questions: [], reviews: [], dated: [], decisions: [] });
  await prisma.workspaceMember.updateMany({ where: { workspaceId, userId: bo.id }, data: { role: "DEVELOPER" } });
  const { dated, decisions } = (await asBo()).data as Waiting;
  assert.deepEqual(dated.map(({ title }) => title), ["Late", "This week, Bo's"]);
  assert.deepEqual(decisions, [], "only an admin can accept or reject");
  await prisma.workspaceMember.deleteMany({ where: { workspaceId, userId: bo.id } });
  assert.equal((await asBo()).error, "WORKSPACE_NOT_FOUND");
});

test("projects keep their order, and of equally urgent work the one due first leads", async (t) => {
  const { send, workspaceId, projectId } = await setupItem(t);
  const names = async () =>
    (await send("GET", `/${workspaceId}/projects`)).body.data.map(({ name }: { name: string }) => name);
  await send("POST", `/${workspaceId}/projects`, { name: "Second" });
  const before = await names();
  const add = (title: string, fields: object = {}) =>
    send("POST", `/${workspaceId}/projects/${projectId}/work-items`, { type: "TASK", title, ...fields });
  await add("No date");
  await add("Later", { dueDate: "2027-06-30" });
  await add("Sooner", { dueDate: "2027-01-31" });
  await add("Urgent", { priority: "URGENT" });
  assert.deepEqual(await names(), before);
  assert.equal(before[1], "Second");

  const { next } = (await send("GET", `/${workspaceId}/projects/${projectId}/standing`)).body.data;
  assert.deepEqual(next.map(({ title }: { title: string }) => title).slice(0, 3), ["Urgent", "Sooner", "Later"]);
});

test("a question goes to whom it is meant for", () => {
  const ada = { userId: "ada", displayName: "Ada Lovelace" };
  const ask = (by: string, content: string, byAssistant = false) => ({ authorUserId: by, content, byAssistant });
  const item = (assigneeUserId: string | null, reporterUserId = "bo") => ({ assigneeUserId, reporterUserId });
  const isMine = (question: ReturnType<typeof ask>, of: ReturnType<typeof item>) => isAskedOf(ada, question, of);

  assert.ok(isMine(ask("ada", "Blue or red?", true), item(null)), "my own assistant asks me");
  assert.ok(!isMine(ask("bo", "Blue or red?", true), item("ada")), "Bo's assistant asks Bo");
  assert.ok(!isMine(ask("ada", "Blue or red?"), item("ada")), "not my own question");
  assert.ok(isMine(ask("bo", "Blue or red?"), item("ada")));
  assert.ok(!isMine(ask("bo", "Blue or red?"), item("cy")));
  assert.ok(isMine(ask("bo", "Blue or red?"), item(null)), "nobody else is concerned: everybody is asked");
  assert.ok(isMine(ask("bo", "Hey @ada lovelace, blue?"), item("cy")));
  assert.ok(!isMine(ask("bo", "Hey @Cy, blue?"), item("ada")));
  assert.ok(isMine(ask("bo", "Mail to me@example.test?"), item(null)), "an address names nobody");
});

test("a question waits until a person answers", async (t) => {
  const { send, workspaceId, item, user } = await setupItem(t);
  const comments = `/${workspaceId}/work-items/${item.id}/comments`;
  // As fast as a computer can be: all in the same millisecond.
  const createdAt = new Date();
  const ask = (byAssistant: boolean, content: string) =>
    prisma.comment.create({
      data: { workspaceId, workItemId: item.id, authorUserId: user.id, content, byAssistant, needsAnswer: true, createdAt },
    });
  const waiting = async () =>
    ((await send("GET", `/${workspaceId}/waiting`)).body.data as Waiting).questions.map(({ text }) => text);
  const listed = async () => (await send("GET", comments)).body.data as { id: string; needsAnswer: boolean; createdAt: string; updatedAt: string }[];

  await ask(true, "Blue?");
  await ask(true, "x".repeat(1_000));
  assert.deepEqual((await waiting()).map((text) => text.length), [5, 301]);

  // Mine is for others, and does not answer itself.
  const mine = await send("POST", comments, { content: "Which shop, anybody?", needsAnswer: true });
  assert.equal(mine.body.data.needsAnswer, true);
  assert.deepEqual(await waiting(), []);
  await send("POST", comments, { content: "I mean the one in Delhi." });
  assert.deepEqual((await listed()).map(({ needsAnswer }) => needsAnswer), [false, false, true, false]);
  const [first] = await listed();
  assert.ok(Date.parse(first!.updatedAt) - Date.parse(first!.createdAt) < 1_000, "answered is not edited");

  const settle = `/${workspaceId}/comments/${mine.body.data.id}/answered`;
  assert.equal((await send("POST", settle)).body.data.needsAnswer, false);
  assert.equal((await send("POST", `/${workspaceId}/comments/nothing/answered`)).status, 404);
  const theirs = await setupItem(t);
  assert.equal((await send("POST", `/${theirs.workspaceId}/comments/${mine.body.data.id}/answered`)).status, 404);
  assert.equal((await theirs.send("POST", `/${theirs.workspaceId}/comments/${mine.body.data.id}/answered`)).status, 404);

  // Finished work waits for nobody.
  await ask(true, "Green?");
  assert.deepEqual(await waiting(), ["Green?"]);
  const done = await prisma.workflowState.findFirstOrThrow({ where: { workflowId: item.workflowId, category: "COMPLETED" } });
  await prisma.workItem.update({ where: { id: item.id }, data: { workflowStateId: done.id } });
  assert.deepEqual(await waiting(), []);
});
