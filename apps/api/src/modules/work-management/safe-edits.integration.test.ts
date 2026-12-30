import assert from "node:assert/strict";
import test from "node:test";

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
