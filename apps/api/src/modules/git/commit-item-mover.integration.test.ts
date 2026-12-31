import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import test, { type TestContext } from "node:test";

import { prisma } from "../../infrastructure/database/prisma.js";
import { setupItem } from "../work-management/item.test-support.js";
import type { CommitSource } from "./github/commit-source.js";
import type { PushedCommit } from "./git.types.js";
import { PrismaProjectRepository } from "../projects/prisma-project.repository.js";
import { PrismaWorkItemHistoryRepository } from "../work-management/repositories/prisma/prisma-work-item-history.repository.js";
import { PrismaWorkItemRepository } from "../work-management/repositories/prisma/prisma-work-item.repository.js";
import { PrismaWorkflowRepository } from "../work-management/repositories/prisma/prisma-workflow.repository.js";
import { WorkItemService } from "../work-management/services/work-item.service.js";
import { PrismaWorkspaceRepository } from "../workspaces/repositories/prisma/prisma-workspace.repository.js";
import { PrismaGitLinkRepository } from "./repositories/prisma/prisma-git-link.repository.js";
import { CommitItemMover } from "./services/commit-item-mover.js";
import { deriveWebhookSecret } from "./webhooks/github-signature.js";

const SECRET = "a-webhook-secret-only-used-by-this-test-file";
const REPOSITORY = { id: 4242, full_name: "acme/shop", default_branch: "main" };
const minutes = (count: number) => new Date(Date.now() + count * 60_000).toISOString();

/** A connected repository, and pushes signed the way GitHub signs them. */
async function setup(t: TestContext, { isOn = true } = {}) {
  /** What GitHub answers when the server asks for missed commits. */
  const onGithub: PushedCommit[] = [];
  const commitSource: CommitSource = {
    listCommits: async () => ({ commits: onGithub, isLastPage: true }),
    listPullRequests: async () => [],
  };
  const world = await setupItem(t, { webhookMasterSecret: SECRET, commitSource });
  const { app, send, workspaceId, projectId, item } = world;
  const connected = await send("POST", `/${workspaceId}/repositories`, {
    name: "shop",
    externalId: "acme/shop",
    url: "https://github.com/acme/shop",
  });
  const repositoryId = connected.body.data.id as string;
  const repositoryUrl = `/${workspaceId}/repositories/${repositoryId}`;
  const setMoves = (movesItems: boolean) => send("PATCH", repositoryUrl, { movesItems });
  if (isOn) assert.equal((await setMoves(true)).status, 204);

  const commit = (message: string, timestamp = minutes(0), id = randomBytes(20).toString("hex")) => ({
    id,
    message,
    timestamp,
    url: `https://github.com/acme/shop/commit/${id}`,
    author: { name: "Lee", email: "lee@example.test" },
  });
  const push = async (commits: ReturnType<typeof commit>[], branch = "main") => {
    const body = JSON.stringify({ ref: `refs/heads/${branch}`, repository: REPOSITORY, commits });
    const signature = createHmac("sha256", deriveWebhookSecret(SECRET, repositoryId))
      .update(body)
      .digest("hex");
    const response = await app.inject({
      method: "POST",
      url: `/api/webhooks/github/${repositoryId}`,
      headers: {
        "content-type": "application/json",
        "x-github-event": "push",
        "x-hub-signature-256": `sha256=${signature}`,
      },
      payload: body,
    });
    assert.equal(response.statusCode, 200, response.body);
  };
  /** The same commits, but found by asking GitHub later. */
  const catchUp = async (commits: ReturnType<typeof commit>[]) => {
    onGithub.splice(
      0,
      onGithub.length,
      ...commits.map(({ id, message, timestamp, url, author }) => ({
        externalId: id,
        message,
        authorName: author.name,
        authorEmail: author.email,
        committedAt: timestamp,
        url,
      })),
    );
    assert.equal((await send("POST", `${repositoryUrl}/missed-commits`)).status, 200);
  };

  const readStates = () => prisma.workflowState.findMany({ where: { workflowId: item.workflowId } });
  const stateOf = async (id: string = item.id) => {
    const { workflowStateId } = await prisma.workItem.findUniqueOrThrow({ where: { id } });
    return (await readStates()).find((state) => state.id === workflowStateId)!.name;
  };
  const moveByHand = async (name: string) => {
    const { status } = await send("POST", `/${workspaceId}/work-items/${item.id}/transition`, {
      targetStateId: (await readStates()).find((state) => state.name === name)!.id,
    });
    assert.equal(status, 200);
  };
  const moves = async () =>
    (await world.history()).filter(({ action }) => action === "TRANSITIONED").length;
  return { ...world, projectId, repositoryId, setMoves, commit, push, catchUp, stateOf, moveByHand, moves };
}

test("the first commit starts an item, and closing it on main finishes it", async (t) => {
  const { item, push, commit, stateOf, history, user, read } = await setup(t);

  await push([commit(`wip: coupon (${item.key})`)], "feature");
  assert.equal(await stateOf(), "In Progress");
  await push([commit(`fix the coupon (${item.key})`)]);
  assert.equal(await stateOf(), "In Progress", "a mention does not finish it");

  const closing = commit(`feat: coupon\n\ncloses ${item.key}`);
  await push([closing], "feature");
  assert.equal(await stateOf(), "In Progress", "not on another branch");
  // The same commit reaches main when the branch is merged.
  await push([closing, commit(`Merge pull request #9 from acme/${item.key}-coupon`)]);
  assert.equal(await stateOf(), "Done");
  assert.ok((await read()).completedAt);

  const last = (await history()).filter(({ action }) => action === "TRANSITIONED").at(-1)!;
  assert.equal(last.actorUserId, user.id);
  assert.deepEqual(JSON.parse(last.metadataJson!), {
    via: "commit",
    commit: { sha: closing.id, by: "Lee" },
  });
});

test("an item nobody started goes through every step the workflow asks for", async (t) => {
  const { item, push, commit, stateOf, moves } = await setup(t);
  await push([commit(`closes ${item.key}`)]);
  assert.equal(await stateOf(), "Done");
  assert.equal(await moves(), 2);
});

test("commits leave work alone that was written down as finished, and finish what was begun", async (t) => {
  const { workspaceId, projectId, user, push, commit, stateOf } = await setup(t);
  const service = new WorkItemService(
    new PrismaWorkItemRepository(),
    new PrismaWorkflowRepository(),
    new PrismaWorkspaceRepository(),
    new PrismaProjectRepository(),
    undefined,
    undefined,
    new PrismaWorkItemHistoryRepository(),
  );
  const create = (stateName: string) =>
    service.createWorkItem({
      workspaceId,
      projectId,
      actorUserId: user.id,
      type: "TASK",
      title: `Already ${stateName}`,
      stateName,
      via: "assistant",
    });
  const [done, begun] = [await create("Done"), await create("In Progress")];

  await push([commit(`tidy ${done.key} and ${begun.key}`)]);
  assert.deepEqual([await stateOf(done.id), await stateOf(begun.id)], ["Done", "In Progress"]);
  await push([commit(`closes ${done.key}, closes ${begun.key}`)]);
  assert.deepEqual([await stateOf(done.id), await stateOf(begun.id)], ["Done", "Done"]);
  const moves = await prisma.workItemHistory.groupBy({
    by: ["workItemId"],
    where: { workspaceId, action: "TRANSITIONED" },
    _count: true,
  });
  assert.deepEqual(moves.map(({ workItemId, _count }) => [workItemId, _count]), [[begun.id, 1]]);
});

test("a commit makes an idea real work, unless it is older than the idea", async (t) => {
  const { item, save, read, push, commit, stateOf } = await setup(t);
  const park = async () => assert.equal((await save({ isIdea: true })).status, 200);

  await park();
  await push([commit(`try ${item.key}`, minutes(-5))]);
  assert.equal(await stateOf(), "Backlog");
  assert.ok((await read()).ideaSince);

  await push([commit(`more on ${item.key}`, minutes(5))]);
  assert.equal(await stateOf(), "In Progress");
  assert.equal((await read()).ideaSince, null);
});

test("what a person opened again stays open, whatever arrives twice", async (t) => {
  const { item, push, catchUp, commit, stateOf, moveByHand, moves } = await setup(t);
  const closing = commit(`closes ${item.key}`);
  await push([closing]);
  await moveByHand("In Progress");

  await push([closing]);
  await catchUp([closing]);
  assert.equal(await stateOf(), "In Progress");

  await moveByHand("Backlog");
  await push([closing]);
  await catchUp([closing]);
  assert.equal(await stateOf(), "Backlog");
  const before = await moves();

  // A new commit is new work.
  await push([commit(`more on ${item.key}`, minutes(1))]);
  assert.equal(await stateOf(), "In Progress");
  assert.equal(await moves(), before + 1);
});

test("a late commit does not undo what a person decided after it was made", async (t) => {
  const { item, push, catchUp, commit, stateOf, moveByHand } = await setup(t);
  await moveByHand("In Progress");
  await moveByHand("Backlog");
  await push([commit(`old work on ${item.key}`, minutes(-60))]);
  assert.equal(await stateOf(), "Backlog");

  await moveByHand("In Progress");
  await moveByHand("Done");
  await moveByHand("In Progress");
  await push([commit(`closes ${item.key}`, minutes(-60))]);
  await catchUp([commit(`closes ${item.key}`, minutes(-60))]);
  assert.equal(await stateOf(), "In Progress");
});

test("missed commits count, but not those from before it was switched on", async (t) => {
  const { item, push, catchUp, commit, stateOf } = await setup(t);
  await push([commit("no item in here")]);
  await catchUp([commit(`closes ${item.key}`, minutes(-60))]);
  assert.equal(await stateOf(), "Backlog");
  await catchUp([commit(`closes ${item.key}`, minutes(1))]);
  assert.equal(await stateOf(), "Done");
});

test("the same push twice at one moment moves an item once", async (t) => {
  const { item, push, commit, stateOf, moves } = await setup(t);
  const closing = commit(`closes ${item.key}`);
  await Promise.all([push([closing]), push([closing]), push([closing])]);
  assert.equal(await stateOf(), "Done");
  assert.equal(await moves(), 2);
});

test("when something else moves the item first, it plans again from there", async (t) => {
  for (const [first, commitSays, end, steps] of [
    ["In Progress", "closes", "Done", 2],
    ["Done", "more on", "Done", 2],
  ] as const) {
    const world = await setup(t);
    const { app, item, push, commit, stateOf, moveByHand, moves, repositoryId, setMoves } = world;
    const items = new PrismaWorkItemRepository();
    const workItems = new WorkItemService(
      items,
      new PrismaWorkflowRepository(),
      new PrismaWorkspaceRepository(),
      new PrismaProjectRepository(),
      undefined,
      undefined,
      new PrismaWorkItemHistoryRepository(),
    );
    const errors: unknown[] = [];
    let isFirstLook = true;
    const mover = new CommitItemMover({
      items: {
        // Right after it looks, someone else moves the item on.
        findById: async (workspaceId, id) => {
          const seen = await items.findById(workspaceId, id);
          if (isFirstLook) {
            isFirstLook = false;
            await moveByHand("In Progress");
            if (first === "Done") await moveByHand("Done");
          }
          return seen;
        },
      },
      workItems,
      workflows: new PrismaWorkflowRepository(),
      history: new PrismaWorkItemHistoryRepository(),
      workspaces: new PrismaWorkspaceRepository(),
      links: new PrismaGitLinkRepository(prisma),
      onError: (error) => errors.push(error),
    });

    // Stored and linked while it is off, so that nothing has moved yet.
    await setMoves(false);
    const made = commit(`${commitSays} ${item.key}`, minutes(5));
    await push([made]);
    await setMoves(true);
    assert.equal(await stateOf(), "Backlog");

    const repository = (await app.gitService.findRepositoryForWebhook(repositoryId))!;
    const stored = await prisma.commit.findFirstOrThrow({ where: { externalId: made.id } });
    await mover.apply(
      repository,
      [
        {
          commit: { ...stored, committedAt: made.timestamp, createdAt: "", updatedAt: "" },
          item,
          closes: commitSays === "closes",
        },
      ],
      { newCommitIds: new Set([stored.id]), isDefaultBranch: true, isCatchUp: false },
    );
    assert.equal(await stateOf(), end);
    assert.equal(await moves(), steps);
    assert.deepEqual(errors, []);
  }
});

test("nothing moves unless an admin switched it on, and only while they are one", async (t) => {
  const { item, push, commit, stateOf, setMoves, send, workspaceId, projectId } = await setup(t, {
    isOn: false,
  });
  const listed = async () =>
    (await send("GET", `/${workspaceId}/repositories`)).body.data.repositories[0].movesItems;
  const setRole = (role: "OWNER" | "DEVELOPER") =>
    prisma.workspaceMember.updateMany({ where: { workspaceId }, data: { role } });

  await push([commit(`closes ${item.key}`)]);
  assert.equal(await stateOf(), "Backlog");
  assert.equal(await listed(), false);

  await setRole("DEVELOPER");
  assert.equal((await setMoves(true)).status, 403);
  await setRole("OWNER");
  assert.equal((await setMoves(true)).status, 204);
  assert.equal(await listed(), true);

  await setRole("DEVELOPER");
  assert.equal(await listed(), false);
  await push([commit(`closes ${item.key}`)]);
  assert.equal(await stateOf(), "Backlog");

  await setRole("OWNER");
  const other = await send("POST", `/${workspaceId}/projects/${projectId}/work-items`, {
    type: "TASK",
    title: "Other",
  });
  assert.equal((await setMoves(false)).status, 204);
  await push([commit(`closes ${other.body.data.key}`)]);
  assert.equal(await stateOf(other.body.data.id), "Backlog");
});

test("another workspace can neither switch it nor be moved by it", async (t) => {
  const mine = await setup(t);
  const theirs = await setup(t);
  const { status } = await mine.send(
    "PATCH",
    `/${mine.workspaceId}/repositories/${theirs.repositoryId}`,
    { movesItems: false },
  );
  assert.equal(status, 404);

  // Both have an item with the same key.
  assert.equal(mine.item.key, theirs.item.key);
  await mine.push([mine.commit(`closes ${mine.item.key}`)]);
  assert.equal(await mine.stateOf(), "Done");
  assert.equal(await theirs.stateOf(), "Backlog");
});

test("with a review column, commits still start and finish items, and leave those in review alone", async (t) => {
  const { item, workspaceId, projectId, send, push, commit, stateOf, moveByHand } = await setup(t);
  const added = await send("POST", `/${workspaceId}/workflows/${item.workflowId}/review-state`);
  assert.equal(added.status, 200);

  await push([commit(`wip (${item.key})`)]);
  assert.equal(await stateOf(), "In Progress");
  await moveByHand("In Review");
  await push([commit(`a remark from the review (${item.key})`, minutes(1))]);
  assert.equal(await stateOf(), "In Review");
  await push([commit(`closes ${item.key}`, minutes(2))]);
  assert.equal(await stateOf(), "Done");

  const other = (
    await send("POST", `/${workspaceId}/projects/${projectId}/work-items`, { type: "BUG", title: "Two" })
  ).body.data;
  await push([commit(`fixes ${other.key}`)]);
  assert.equal(await stateOf(other.id), "Done", "from the backlog, past the review");
});
