import assert from "node:assert/strict";
import test from "node:test";

import {
  DemoRateLimitedError,
  DemoUnavailableError,
} from "./demo.errors.js";
import {
  DEMO_COMMENTS,
  DEMO_ITEMS,
  DEMO_PEOPLE,
} from "./demo.seed.js";
import { buildDemoStack } from "./demo.test-support.js";

test("start() builds a workspace with teammates, a project, linked work and a session", async () => {
  const stack = buildDemoStack();

  const session = await stack.demoService.start();

  assert.ok(session.accessToken);
  assert.ok(session.refreshToken);
  assert.ok(session.workspaceId);
  assert.ok(session.projectId);

  const members = await stack.workspaceRepository.listMemberships(
    session.workspaceId,
  );
  assert.equal(members.length, 1 + DEMO_PEOPLE.length);
  assert.equal(
    members.find((member) => member.userId === session.user.id)?.role,
    "OWNER",
  );

  const items = await stack.workItemRepository.findByWorkspace(
    session.workspaceId,
    session.projectId,
  );
  assert.equal(items.length, DEMO_ITEMS.length);
  assert.equal(items[0]!.key, "CHK-1");

  const byId = new Map(items.map((item) => [item.id, item]));
  for (const item of items) {
    if (item.type === "EPIC") {
      assert.equal(item.parentId, null);
    } else {
      const parent = byId.get(item.parentId ?? "");
      assert.ok(parent, `${item.title} has a parent`);
      if (item.type === "FEATURE") {
        assert.equal(parent.type, "EPIC");
      }
    }
  }

  const states = await stack.workflowRepository.findStatesByWorkflow(
    items[0]!.workflowId,
  );
  const nameOf = (stateId: string) =>
    states.find((state) => state.id === stateId)?.name;
  for (const wanted of ["Backlog", "In Progress", "Done"] as const) {
    assert.equal(
      items.filter((item) => nameOf(item.workflowStateId) === wanted).length,
      DEMO_ITEMS.filter((item) => item.state === wanted).length,
      `items in ${wanted}`,
    );
  }

  const commentCounts = await Promise.all(
    items.map(
      async (item) =>
        (await stack.commentRepository.findByWorkItem(session.workspaceId, item.id))
          .length,
    ),
  );
  assert.equal(
    commentCounts.reduce((total, count) => total + count, 0),
    DEMO_COMMENTS.length,
  );

  // History names a teammate, not only the visitor, so it reads like a team.
  const histories = await Promise.all(
    items.map((item) =>
      stack.historyRepository.findByWorkItem(session.workspaceId, item.id),
    ),
  );
  const actors = new Set(histories.flat().map((entry) => entry.actorUserId));
  assert.ok(actors.size > 1);
});

test("two demos never share an address, a workspace or any work", async () => {
  const stack = buildDemoStack();

  const first = await stack.demoService.start();
  const second = await stack.demoService.start();

  assert.notEqual(first.user.email, second.user.email);
  assert.notEqual(first.workspaceId, second.workspaceId);
  assert.equal(
    (await stack.workItemRepository.findByWorkspace(first.workspaceId)).length,
    DEMO_ITEMS.length,
  );
});

test("start() refuses with DemoRateLimitedError when too many demos began in the last hour, writing nothing", async () => {
  const stack = buildDemoStack({ demo: { maxDemosPerHour: 2 } });

  await stack.demoService.start();
  await stack.demoService.start();
  const accountsBefore = stack.users.demoUserIds().length;

  await assert.rejects(stack.demoService.start(), DemoRateLimitedError);
  assert.equal(stack.users.demoUserIds().length, accountsBefore);
});

test("start() refuses with DemoUnavailableError when too many demos are alive", async () => {
  const stack = buildDemoStack({ demo: { maxLiveDemos: 1 } });

  await stack.demoService.start();

  await assert.rejects(stack.demoService.start(), DemoUnavailableError);
});

test("the next start sweeps expired demos and never touches a real account", async () => {
  let clock = new Date("2026-12-18T10:00:00Z");
  const stack = buildDemoStack({
    demo: { now: () => clock, ttlMs: 24 * 60 * 60 * 1_000 },
  });

  const real = await stack.users.create({
    email: "real-person@example.com",
    passwordHash: "not-a-demo",
    displayName: "Real Person",
  });

  const old = await stack.demoService.start();
  assert.ok(await stack.users.findById(old.user.id));

  // Half a day later the demo is still alive and still there.
  clock = new Date("2026-12-19T00:00:00Z");
  await stack.demoService.start();
  assert.ok(await stack.users.findById(old.user.id));

  // Past the first demo's 24 hours: the next start removes it.
  clock = new Date("2026-12-19T11:00:00Z");
  await stack.demoService.start();

  assert.equal(await stack.users.findById(old.user.id), null);
  assert.ok(await stack.users.findById(real.id), "a normal account survives the sweep");
});
