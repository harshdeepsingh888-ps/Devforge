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
import type {
  ProjectStanding,
  RecentEntry,
  WorkspaceOverview,
} from "./project-standing.service.js";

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
    [
      ["decision", 0], ["decision", 0],
      ["change", 1], ["change", 1],
      ["note", 1], ["note", 1],
      ["change", 1],
      // Created in one go, in the order they were created.
      ["change", 6],
      ["commit", 2], ["commit", 1],
    ],
  );
  // Two moves, told as one.
  const [, , started, finished] = found.recent.map((entry) => (entry.kind === "change" ? entry : null));
  assert.equal(started!.items[0]!.key, silent.key);
  assert.deepEqual([finished!.change.fromState, finished!.change.toState], ["Backlog", "Done"]);
  assert.equal(finished!.change.actor!.displayName, "Ada");
  const created = found.recent.find(({ items }) => items.length === 6)!;
  assert.deepEqual(created.items.map(({ key }) => key), [first, epic, silent, stopped, done, urgent].map(({ key }) => key));
  assert.doesNotMatch(JSON.stringify(found), /lee-private|@example/);
});

test("the overview says of every project what its own page says", async (t) => {
  const { item, add, move, note, commit, save, send, workspaceId, projectId } = await setup(t);
  const overview = async () => {
    const { status, body } = await send("GET", `/${workspaceId}/overview`);
    assert.equal(status, 200);
    return body.data as WorkspaceOverview;
  };
  const project = async (name: string) =>
    (await send("POST", `/${workspaceId}/projects`, { name })).body.data as { id: string };
  const leave = (id: string, content: string) =>
    send("POST", `/${workspaceId}/projects/${id}/notes`, { content });

  // Everything that could be counted or dated in two ways.
  const epic = await add({ type: "EPIC", title: "Payments" });
  const stopped = await add({ title: "Stopped", parentId: epic.id });
  const silent = await add({ title: "Silent" });
  const done = await add({ title: "Done", parentId: epic.id });
  await send("POST", `/${workspaceId}/projects/${projectId}/work-items`, {
    type: "TASK", title: "An idea", isIdea: true,
  });
  await move(stopped, "In Progress");
  await note(stopped, "Next: fix Safari.");
  await commit("wip", "2026-01-03T00:00:00Z", stopped);
  await move(done, "In Progress", "Done");
  await move(silent, "In Progress");
  await leave(projectId, `Login works. ${"x".repeat(1_000)}`);
  await save({ title: "Went on" });

  const empty = await project("Nothing yet");
  const noted = await project("Only a note");
  await leave(noted.id, "Begin with the map.");
  const decided = await project("Only a decision");
  await send("POST", `/${workspaceId}/adrs`, {
    title: "Map", context: "c", decision: "d", consequences: "e", projectId: decided.id,
  });
  // Holds for the whole workspace, so it is no activity of any one project.
  await send("POST", `/${workspaceId}/adrs`, {
    title: "Node", context: "c", decision: "d", consequences: "e",
  });
  const archived = await project("Over");
  const addTo = () =>
    send("POST", `/${workspaceId}/projects/${archived.id}/work-items`, { type: "TASK", title: "Late" });
  assert.equal((await addTo()).status, 201);
  assert.equal(
    (await send("PATCH", `/${workspaceId}/projects/${archived.id}`, { name: "All over" })).body.data.name,
    "All over",
  );
  await send("PATCH", `/${workspaceId}/projects/${archived.id}/status`, { status: "ARCHIVED" });
  const late = await addTo();
  assert.deepEqual([late.status, late.body.error], [409, "PROJECT_ARCHIVED"]);

  const { projects, projectCount } = await overview();
  assert.deepEqual(projects.map(({ id }) => id), [decided.id, noted.id, projectId, empty.id]);
  assert.equal(projectCount, 4);
  for (const { id, name, counts, lastActivityAt, note: left, stoppedAt } of projects) {
    const { body } = await send("GET", `/${workspaceId}/projects/${id}/standing`);
    const own = body.data as ProjectStanding;
    assert.deepEqual({ counts, lastActivityAt }, { counts: own.counts, lastActivityAt: own.lastActivityAt }, name);
    assert.deepEqual(left && { ...left, text: "" }, own.note && { ...own.note, text: "" }, name);
    const first = own.doing.find(({ hasNoTrace }) => !hasNoTrace);
    assert.deepEqual(stoppedAt, first ? { id: first.id, key: first.key, title: first.title } : null, name);
  }
  const main = projects[2]!;
  assert.deepEqual(main.counts, { done: 1, doing: 2, waiting: 1, total: 4 });
  assert.equal(main.stoppedAt!.id, stopped.id);
  assert.equal(main.note!.isOutdated, true);
  assert.equal(main.note!.text.length, 401);
  assert.notEqual(item.id, stopped.id);
  assert.equal(projects[3]!.lastActivityAt, null);

  // Not a member there.
  const theirs = await setup(t);
  assert.equal((await send("GET", `/${theirs.workspaceId}/overview`)).status, 404);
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
      lastNotes: [...found.lastNotes].sort(byItem),
      lastCommits: found.lastCommits.map((one) => ({ ...one, commit: tidy(one.commit) })).sort(byItem),
      lastChanges: found.lastChanges.map((change) => JSON.stringify(Object.entries(change).sort())).sort(),
    };
  };
  const found = await read(real);
  assert.deepEqual(found, await read(simple));
  assert.equal(found.lastNotes.length, 2);
  assert.equal(found.lastCommits.length, 2);

  const since = new Date("2026-01-15T00:00:00Z");
  for (const window of [{ limit: 5 }, { limit: 50, since }]) {
    const readTimeline = async (source: typeof real | typeof simple) => {
      const { commits, ...rest } = await source.readTimeline(workspaceId, projectId, window);
      return { ...rest, commits: commits.map((one) => ({ ...one, workItemIds: [...one.workItemIds].sort() })) };
    };
    const timeline = await readTimeline(real);
    assert.deepEqual(timeline, await readTimeline(simple));
    assert.equal(timeline.commits.length, window.since ? 8 : 5);
    assert.ok(timeline.changes.every(({ action }) => action !== "COMMENTED"));
  }
});

test("what happened can be read further back, and says when there is more", async (t) => {
  const { add, note, save, item, user, send, workspaceId, projectId, standing } = await setup(t);
  for (let i = 1; i <= 16; i += 1) await add({ title: `Planned ${i}` });
  // One entry, so a long plan does not push everything else out.
  assert.deepEqual((await standing()).recent.map(({ items }) => items.length), [17]);
  assert.equal((await standing()).hasMoreRecent, false);
  await save({ description: "A secret plan" });
  await save({ description: "Another plan", priority: "HIGH" });
  await save({ storyPoints: 3 });
  await save({ assigneeUserId: user.id });
  await save({ title: "Renamed" });
  for (let i = 1; i <= 20; i += 1) await note(item, `Note ${i}`);

  const short = await standing();
  assert.equal(short.recent.length, 15);
  assert.equal(short.hasMoreRecent, true);

  const read = (query: string, project = projectId) =>
    send("GET", `/${workspaceId}/projects/${project}/changes${query}`);
  const { entries, hasMore } = (await read("")).body.data as { entries: RecentEntry[]; hasMore: boolean };
  assert.equal(hasMore, false);
  assert.deepEqual(entries.slice(0, 15), short.recent);
  assert.deepEqual(entries.slice(20).map(({ kind }) => kind), ["change", "change"]);
  // Filled in one by one, with the description changed twice, is still one edit.
  const edit = entries[20]!;
  assert.ok(edit.kind === "change");
  assert.match(edit.change.metadataJson!, /^\{"changes":\[\{"field":"description","from":"…","isEmptyNow":false\},.*"priority","from":"MEDIUM","to":"HIGH".*"storyPoints".*"assignee".*"title"/);
  assert.equal(edit.change.toAssignee!.displayName, "Ada");
  // What a description said before is read on the item, not here.
  assert.doesNotMatch(JSON.stringify(entries), /secret plan/);

  assert.equal((await read("?limit=20")).body.data.hasMore, true);
  for (const bad of ["?limit=0", "?limit=201", "?limit=x"]) assert.equal((await read(bad)).status, 400, bad);
  assert.equal((await read("", "nope")).status, 404);
  const theirs = await setup(t);
  assert.equal((await read("", theirs.projectId)).status, 404);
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
    {
      text: "Login works.\nNext: logout.",
      by: "Ada",
      at: "",
      byAssistant: false,
      assistantName: null,
      isOutdated: false,
    },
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

test("a project says what was finished lately, and when", async (t) => {
  const { add, move, standing, item, send, workspaceId } = await setup(t);
  const DAY = 24 * 60 * 60 * 1000;
  const ago = (days: number) => new Date(Date.now() - days * DAY);
  /** Written down long ago and finished so many days ago. */
  const finish = async (title: string, days: number) => {
    const made = await add({ title });
    await move(made, "In Progress", "Done");
    await prisma.workItem.update({
      where: { id: made.id },
      data: { createdAt: ago(90), completedAt: ago(days) },
    });
    return made;
  };
  await finish("Older", 20);
  await finish("Long ago", 40);
  await finish("Newer", 2);
  const reopened = await finish("Not after all", 1);
  await move(reopened, "In Progress");

  // Written down as done already: nobody knows when it was finished.
  const before = await add({ title: "Done before" });
  await move(before, "In Progress", "Done");
  const { createdAt } = await prisma.workItem.findUniqueOrThrow({ where: { id: before.id } });
  await prisma.workItem.update({ where: { id: before.id }, data: { completedAt: createdAt } });
  // Made and moved to done a few seconds later, as an assistant does with a small fix.
  const quick = await add({ title: "Quick fix" });
  await move(quick, "In Progress", "Done");
  await prisma.workItem.update({
    where: { id: quick.id },
    data: { createdAt: new Date(Date.now() - 5_000) },
  });
  // Not doing something is not finishing it.
  await prisma.workItem.update({ where: { id: item.id }, data: { createdAt: ago(90) } });
  assert.equal((await send("POST", `/${workspaceId}/work-items/${item.id}/drop`, {})).status, 200);

  const { finished, writtenDownDone, counts } = await standing();
  assert.equal(writtenDownDone, 1);
  assert.deepEqual(finished.map(({ title }) => title), ["Quick fix", "Newer", "Older"]);
  assert.ok(Math.abs(Date.parse(finished[1]!.at) - ago(2).getTime()) < 60_000);
  assert.deepEqual(counts, { done: 5, doing: 1, waiting: 0, total: 6 });
});
