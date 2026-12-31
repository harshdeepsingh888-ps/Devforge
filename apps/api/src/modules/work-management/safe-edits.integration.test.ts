import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test, { type TestContext } from "node:test";

import { prisma } from "../../infrastructure/database/prisma.js";
import { setupItem } from "./item.test-support.js";

test("a description someone else changed is not replaced, and comes back with the refusal", async (t) => {
  const { item, save, read } = await setupItem(t);
  const seen = { descriptionVersion: item.descriptionVersion };

  const first = await save({ description: "Ada's text", seen });
  assert.equal(first.status, 200);
  assert.notEqual(first.body.data.descriptionVersion, item.descriptionVersion);

  const late = await save({ description: "Bob's text", seen });
  assert.equal(late.status, 409);
  assert.equal(late.body.error, "TEXT_CHANGED");
  assert.equal(late.body.data.description, "Ada's text");
  assert.equal((await read()).description, "Ada's text");

  // Having seen it, Bob may replace it.
  const again = await save({
    description: "Bob's text",
    seen: { descriptionVersion: late.body.data.descriptionVersion },
  });
  assert.equal(again.status, 200);
  assert.equal((await read()).description, "Bob's text");
});

test("a title someone else changed is not replaced", async (t) => {
  const { save, read } = await setupItem(t);
  const seen = { title: "First title" };

  assert.equal((await save({ title: "Ada's title", seen })).status, 200);
  const late = await save({ title: "Bob's title", seen });
  assert.equal(late.status, 409);
  assert.equal(late.body.data.title, "Ada's title");
  assert.equal((await read()).title, "Ada's title");

  // Writing what is already there takes nothing away.
  assert.equal((await save({ title: "Ada's title", seen })).status, 200);
});

/** The item's project with two more people who can take it. */
async function withPeople(t: TestContext) {
  const world = await setupItem(t);
  const join = async (displayName: string): Promise<string> => {
    const { user } = (
      await world.app.inject({
        method: "POST",
        url: "/api/auth/register",
        payload: {
          email: `safe-${randomBytes(6).toString("hex")}@example.test`,
          password: randomBytes(9).toString("base64url"),
          displayName,
        },
      })
    ).json();
    t.after(() => prisma.user.deleteMany({ where: { id: user.id } }));
    await world.send("POST", `/${world.workspaceId}/members`, { userId: user.id, role: "DEVELOPER" });
    return user.id;
  };
  return { ...world, nisha: await join("Nisha"), ravi: await join("Ravi") };
}

test("an item somebody took is not taken from them unseen", async (t) => {
  const { save, read, nisha, ravi } = await withPeople(t);
  const seen = { assigneeUserId: null };
  assert.equal((await save({ assigneeUserId: nisha, seen })).status, 200);

  const late = await save({ assigneeUserId: ravi, priority: "HIGH", seen });
  assert.deepEqual([late.status, late.body.error], [409, "ASSIGNEE_CHANGED"]);
  assert.match(late.body.message, /Somebody else took/);
  assert.equal(late.body.data.assigneeUserId, nisha);
  assert.deepEqual([(await read()).assigneeUserId, (await read()).priority], [nisha, "MEDIUM"]);

  // The same person again takes it from nobody, and having seen her, he may take it.
  assert.equal((await save({ assigneeUserId: nisha, seen })).status, 200);
  assert.equal((await save({ assigneeUserId: ravi, seen: { assigneeUserId: nisha } })).status, 200);
  // Nor does a stale view stop a change to something else.
  assert.equal((await save({ priority: "LOW", seen })).status, 200);

  assert.equal((await save({ assigneeUserId: null })).status, 200, "without `seen` it is saved as before");
  const gone = await save({ assigneeUserId: nisha, seen: { assigneeUserId: ravi } });
  assert.match(gone.body.message, /was taken off/);
});

test("of two people who take it at the same moment one gets it, and the history is right", async (t) => {
  const { send, save, read, workspaceId, item, nisha, ravi } = await withPeople(t);
  for (let round = 0; round < 5; round += 1) {
    await save({ assigneeUserId: null });
    const seen = { assigneeUserId: null };
    const answers = await Promise.all([nisha, ravi].map((assigneeUserId) => save({ assigneeUserId, seen })));
    assert.deepEqual(answers.map(({ status }) => status).sort(), [200, 409], `round ${round}`);
    const winner = answers.find(({ status }) => status === 200)!.body.data.assigneeUserId;
    assert.equal((await read()).assigneeUserId, winner);
    const last = (await send("GET", `/${workspaceId}/work-items/${item.id}/history`)).body.data.at(-1);
    assert.deepEqual([last.fromAssigneeUserId, last.toAssigneeUserId], [null, winner]);
  }
});

test("changes to different fields are both kept", async (t) => {
  const { item, save, read } = await setupItem(t);

  assert.equal((await save({ priority: "URGENT", title: "New title" })).status, 200);
  const other = await save({
    description: "New text",
    seen: { descriptionVersion: item.descriptionVersion },
  });
  assert.equal(other.status, 200);

  const { title, description, priority } = await read();
  assert.deepEqual([title, description, priority], ["New title", "New text", "URGENT"]);
});

test("a refused text takes the rest of its request with it", async (t) => {
  const { item, save, read } = await setupItem(t);
  await save({ description: "Ada's text" });

  const late = await save({
    description: "Bob's text",
    priority: "LOW",
    seen: { descriptionVersion: item.descriptionVersion },
  });
  assert.equal(late.status, 409);
  assert.equal((await read()).priority, "MEDIUM");
});

test("of many saves at the same moment exactly one goes through", async (t) => {
  const { item, save, read } = await setupItem(t);
  const texts = ["one", "two", "three", "four", "five"];

  const answers = await Promise.all(
    texts.map((description) =>
      save({ description, seen: { descriptionVersion: item.descriptionVersion } }),
    ),
  );

  const statuses = answers.map(({ status }) => status);
  assert.deepEqual([...statuses].sort(), [200, 409, 409, 409, 409]);
  assert.equal((await read()).description, texts[statuses.indexOf(200)]);
});

test("a client that does not say what it saw can still save", async (t) => {
  const { save, read } = await setupItem(t);
  assert.equal((await save({ description: null })).status, 200);
  assert.equal((await save({ description: "Back again" })).status, 200);
  assert.equal((await read()).description, "Back again");
});
