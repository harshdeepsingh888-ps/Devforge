import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test, { type TestContext } from "node:test";

import { prisma } from "../../infrastructure/database/prisma.js";
import { PrismaCommitRepository } from "../git/repositories/prisma/prisma-commit.repository.js";
import { PrismaGitLinkRepository } from "../git/repositories/prisma/prisma-git-link.repository.js";
import { setupItem } from "../work-management/item.test-support.js";
import { PrismaCommentRepository } from "../work-management/repositories/prisma/prisma-comment.repository.js";
import { PrismaWorkItemHistoryRepository } from "../work-management/repositories/prisma/prisma-work-item-history.repository.js";
import { PrismaWorkItemRepository } from "../work-management/repositories/prisma/prisma-work-item.repository.js";
import { InMemoryProjectActivityRepository } from "./in-memory-project-activity.repository.js";
import { PrismaProjectActivityRepository } from "./prisma-project-activity.repository.js";
import type { ProjectStanding } from "./project-standing.service.js";

/** A project somebody left half done. */
async function setup(t: TestContext) {
  const world = await setupItem(t);
  const { send, workspaceId, projectId } = world;

  const add = async (fields: object) => {
    const { status, body } = await send(
      "POST",
      `/${workspaceId}/projects/${projectId}/work-items`,
      { type: "TASK", ...fields },
    );
    assert.equal(status, 201, JSON.stringify(body));
    return body.data as { id: string; key: string; workflowId: string };
  };
  const states = async (workflowId: string) =>
    new Map(
      (await prisma.workflowState.findMany({ where: { workflowId } })).map(({ name, id }) => [name, id]),
    );
  const move = async (item: { id: string; workflowId: string }, ...names: string[]) => {
    const ids = await states(item.workflowId);
    for (const name of names) {
      const { status } = await send("POST", `/${workspaceId}/work-items/${item.id}/transition`, {
        targetStateId: ids.get(name),
      });
      assert.equal(status, 200, name);
    }
  };
  const note = (item: { id: string }, content: string) =>
    send("POST", `/${workspaceId}/work-items/${item.id}/comments`, { content });

  const repository = await prisma.repository.create({
    data: { workspaceId, name: "shop", externalId: randomBytes(6).toString("hex"), url: "https://github.com/x/shop" },
  });
  const commit = (message: string, committedAt: string, ...items: { id: string }[]) =>
    prisma.commit.create({
      data: {
        workspaceId,
        repositoryId: repository.id,
        externalId: randomBytes(20).toString("hex"),
        message,
        authorName: "Lee",
        authorEmail: "lee-private@example.test",
        committedAt: new Date(committedAt),
        url: "https://github.com/x/shop/commit/1",
        workItemLinks: { create: items.map(({ id }) => ({ workItemId: id, workspaceId })) },
      },
    });
  const standing = async () => {
    const { status, body } = await send("GET", `/${workspaceId}/projects/${projectId}/standing`);
    assert.equal(status, 200);
    return body.data as ProjectStanding;
  };
  return { ...world, add, move, note, commit, standing };
}

test("a project says where it stopped, what comes next and what was decided", async (t) => {
  const { item: first, add, move, note, commit, standing, send, workspaceId, projectId } = await setup(t);
  const epic = await add({ type: "EPIC", title: "Payments", priority: "URGENT" });
  const silent = await add({ title: "Silent" });
  const stopped = await add({ title: "Stopped", parentId: epic.id });
  const done = await add({ title: "Done", parentId: epic.id });
  const urgent = await add({ type: "BUG", title: "Urgent", priority: "URGENT" });

  await move(stopped, "In Progress");
  await note(stopped, "Works on Chrome.");
  await note(stopped, "Next: fix Safari.");
  await commit("older (x)", "2026-01-02T00:00:00Z", stopped);
  await commit("wip: newer", "2026-01-03T00:00:00Z", stopped, done);
  await move(done, "In Progress", "Done");
  // Started last, and then nothing. It must not pass for where the work stopped.
  await move(silent, "In Progress");

  for (const [title, action] of [["Native app", "reject"], ["Map library", null]] as const) {
    const { body } = await send("POST", `/${workspaceId}/adrs`, {
      title, context: "c", decision: "d", consequences: "e", projectId,
    });
    if (action) await prisma.architectureDecision.update({ where: { id: body.data.id }, data: { status: "REJECTED" } });
  }

  const found = await standing();
  // The epic only groups others; it is not work of its own.
  assert.deepEqual(found.counts, { done: 1, doing: 2, waiting: 2, total: 5 });
  assert.deepEqual(found.doing.map(({ title, hasNoTrace }) => [title, hasNoTrace]), [
    ["Stopped", false],
    ["Silent", true],
  ]);
  const [top, last] = found.doing;
  assert.equal(top!.lastNote!.text, "Next: fix Safari.");
  assert.equal(top!.lastNote!.by, "Ada");
  assert.equal(top!.lastCommit!.message, "wip: newer");
  assert.equal(top!.partOf, `${epic.key} Payments`);
  assert.ok(last!.since);
  assert.equal(last!.lastNote, null);

  assert.deepEqual(found.next.map(({ key }) => key), [urgent.key, first.key]);
  assert.deepEqual(found.groups, [{ key: epic.key, title: "Payments", done: 1, total: 2 }]);
  assert.deepEqual(
    found.decisions.map(({ title, status }) => [title, status]),
    [["Map library", "PROPOSED"], ["Native app", "REJECTED"]],
  );
  assert.deepEqual(
    found.recent.map(({ kind, items }) => [kind, items.length]),
    [["finished", 1], ["note", 1], ["note", 1], ["commit", 2], ["commit", 1]],
  );
  assert.doesNotMatch(JSON.stringify(found), /lee-private|@example/);
});

test("a comment counts as activity, though it does not change the item", async (t) => {
  const { item, note, standing } = await setup(t);
  await prisma.workItem.update({ where: { id: item.id }, data: { title: "First title" } });
  const before = (await standing()).lastActivityAt!;
  await note(item, "Still thinking");
  assert.ok(Date.parse((await standing()).lastActivityAt!) > Date.parse(before));
});

test("an edit after the start is a trace, one before it is not", async (t) => {
  const { item, add, move, save, standing } = await setup(t);
  const other = await add({ title: "Edited before" });
  await save({ title: "Edited first" });
  await move({ ...other }, "In Progress");
  await move({ ...item, workflowId: other.workflowId }, "In Progress");
  const silent = async () => (await standing()).doing.filter((one) => one.hasNoTrace).map(({ title }) => title);

  assert.deepEqual((await silent()).sort(), ["Edited before", "Edited first"]);
  await save({ description: "Found out why" });
  assert.deepEqual(await silent(), ["Edited before"]);
});

test("another workspace's project, and one that is not there, are not found", async (t) => {
  const mine = await setup(t);
  const theirs = await setup(t);
  for (const projectId of [theirs.projectId, "nope"]) {
    const { status } = await mine.send("GET", `/${mine.workspaceId}/projects/${projectId}/standing`);
    assert.equal(status, 404);
  }
  // Not a member there: the workspace itself does not exist for them.
  const { status } = await mine.send("GET", `/${theirs.workspaceId}/projects/${theirs.projectId}/standing`);
  assert.equal(status, 404);
});

test("the database and the in-memory version find the same", async (t) => {
  const { item, add, note, commit, save, workspaceId, projectId } = await setup(t);
  const other = await add({ title: "Other" });
  await add({ title: "Untouched" });
  for (let i = 1; i <= 12; i += 1) await note(i % 3 ? item : other, `Note ${i}`);
  for (let i = 1; i <= 12; i += 1) {
    await commit(`Commit ${i}`, `2026-01-${String(i + 10)}T00:00:00Z`, ...(i % 4 ? [item] : [item, other]));
  }
  await save({ title: "Changed" });

  const real = new PrismaProjectActivityRepository(prisma);
  const simple = new InMemoryProjectActivityRepository({
    workItems: new PrismaWorkItemRepository(),
    comments: new PrismaCommentRepository(),
    history: new PrismaWorkItemHistoryRepository(),
    commits: new PrismaCommitRepository(prisma),
    gitLinks: new PrismaGitLinkRepository(prisma),
  });
  const read = async (source: typeof real | typeof simple) => {
    const found = await source.read(workspaceId, projectId, [item.id, other.id]);
    const byItem = (a: { workItemId: string }, b: { workItemId: string }) =>
      a.workItemId.localeCompare(b.workItemId);
    const tidy = <T extends { workItemIds: string[] }>(one: T) => ({ ...one, workItemIds: [...one.workItemIds].sort() });
    return {
      ...found,
      recentCommits: found.recentCommits.map(tidy),
      lastNotes: [...found.lastNotes].sort(byItem),
      lastCommits: found.lastCommits.map((one) => ({ ...one, commit: tidy(one.commit) })).sort(byItem),
      lastChanges: found.lastChanges.map((change) => JSON.stringify(Object.entries(change).sort())).sort(),
    };
  };
  const found = await read(real);
  assert.deepEqual(found, await read(simple));
  assert.equal(found.recentNotes.length, 10);
  assert.equal(found.lastNotes.length, 2);
  assert.equal(found.lastCommits.length, 2);
});

test("a note says where the project was left, and later work marks it as outdated", async (t) => {
  const { send, workspaceId, projectId, save, standing } = await setup(t);
  const leave = (content: unknown, project = projectId) =>
    send("POST", `/${workspaceId}/projects/${project}/notes`, { content });
  assert.equal((await standing()).note, null);

  const first = await leave("  Login works.\nNext: logout.  ");
  assert.equal(first.status, 201);
  const { note } = first.body.data as ProjectStanding;
  assert.deepEqual(
    { ...note, at: "" },
    { text: "Login works.\nNext: logout.", by: "Ada", at: "", byAssistant: false, isOutdated: false },
  );
  assert.equal((await standing()).lastActivityAt, note!.at);

  await save({ title: "Went on" });
  assert.equal((await standing()).note!.isOutdated, true);

  await leave("Logout works too.");
  const found = await standing();
  assert.equal(found.note!.text, "Logout works too.");
  assert.equal(found.note!.isOutdated, false);
  // The one before it is not lost.
  assert.deepEqual(
    found.recent.flatMap((entry) => (entry.kind === "project-note" ? [entry.note.text] : [])),
    ["Login works.\nNext: logout."],
  );

  for (const bad of ["", "  \n ", "x".repeat(5_001), undefined]) {
    assert.equal((await leave(bad)).status, 400);
  }
  assert.equal((await leave("Hello", "nope")).status, 404);
});

test("a note stays in its workspace, and a viewer can read but not leave one", async (t) => {
  const mine = await setup(t);
  const theirs = await setup(t);
  const write = (workspaceId: string, projectId: string) =>
    mine.send("POST", `/${workspaceId}/projects/${projectId}/notes`, { content: "Hello" });

  assert.equal((await write(mine.workspaceId, theirs.projectId)).status, 404);
  assert.equal((await write(theirs.workspaceId, theirs.projectId)).status, 404);
  assert.equal(await prisma.projectNote.count({ where: { projectId: theirs.projectId } }), 0);

  assert.equal((await write(mine.workspaceId, mine.projectId)).status, 201);
  await prisma.workspaceMember.updateMany({
    where: { workspaceId: mine.workspaceId },
    data: { role: "VIEWER" },
  });
  assert.equal((await write(mine.workspaceId, mine.projectId)).status, 403);
  assert.equal((await mine.standing()).note!.text, "Hello");
});
