import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test, { type TestContext } from "node:test";

import { prisma } from "../../infrastructure/database/prisma.js";
import { setupItem } from "../work-management/item.test-support.js";
import { excerptOf, type SearchResult } from "./search.repository.js";

async function setup(t: TestContext) {
  const world = await setupItem(t);
  const { send, workspaceId, projectId, item } = world;
  const search = async (text: string) => {
    const { status, body } = await send("GET", `/${workspaceId}/search?text=${encodeURIComponent(text)}`);
    assert.equal(status, 200, JSON.stringify(body));
    return body.data as SearchResult;
  };
  const add = async (title: string, description?: string) =>
    (
      await send("POST", `/${workspaceId}/projects/${projectId}/work-items`, {
        type: "TASK",
        title,
        ...(description && { description }),
      })
    ).body.data as { id: string; key: string };
  const comment = (content: string) =>
    send("POST", `/${workspaceId}/work-items/${item.id}/comments`, { content });
  const commit = async (message: string, linked = true) => {
    const externalId = randomBytes(20).toString("hex");
    const repository = await prisma.repository.upsert({
      where: { workspaceId_externalId: { workspaceId, externalId: "acme/shop" } },
      update: {},
      create: { workspaceId, externalId: "acme/shop", name: "shop", provider: "GITHUB", url: "https://github.com/acme/shop" },
    });
    await prisma.commit.create({
      data: {
        workspaceId,
        repositoryId: repository.id,
        externalId,
        message,
        authorName: "Lee",
        authorEmail: "lee-private@example.test",
        committedAt: new Date(),
        url: `https://github.com/acme/shop/commit/${externalId}`,
        ...(linked && { workItemLinks: { create: { workspaceId, workItemId: item.id } } }),
      },
    });
    return externalId;
  };
  const found = ({ more: _, ...kinds }: SearchResult) =>
    Object.fromEntries(Object.entries(kinds).map(([kind, { length }]) => [kind, length]));
  return { ...world, search, add, comment, commit, found };
}

test("a word is found wherever it was written", async (t) => {
  const { item, projectId, workspaceId, send, search, add, comment, commit, found } = await setup(t);
  assert.deepEqual(found(await search("safari")), { items: 0, comments: 0, notes: 0, commits: 0, decisions: 0 });

  const titled = await add("Safari loses the cart");
  const described = await add("Cart is empty", "Only in Safari, after a reload.");
  await comment("Reproduced it in SAFARI 17.");
  await send("POST", `/${workspaceId}/projects/${projectId}/notes`, { content: "Stopped at the Safari bug." });
  const sha = await commit("fix the cart in safari");
  await send("POST", `/${workspaceId}/adrs`, {
    title: "Browsers we support",
    context: "Many use an old one.",
    decision: "The last two versions.",
    consequences: "Old Safari is out.",
  });

  const result = await search("safari");
  assert.deepEqual(found(result), { items: 2, comments: 1, notes: 1, commits: 1, decisions: 1 });
  assert.deepEqual(result.more, []);
  // A title that has it comes before a text that has it.
  assert.deepEqual(result.items.map(({ key, excerpt }) => [key, excerpt]), [
    [titled.key, null],
    [described.key, "Only in Safari, after a reload."],
  ]);
  assert.equal(result.comments[0]!.item.key, item.key);
  assert.equal(result.comments[0]!.by, "Ada");
  assert.equal(result.notes[0]!.project.name, "Shop");
  assert.deepEqual(result.commits[0]!.items.map(({ key }) => key), [item.key]);
  assert.equal(result.decisions[0]!.excerpt, "Old Safari is out.");
  assert.doesNotMatch(JSON.stringify(result), /lee-private/);

  assert.equal((await search(sha.slice(0, 7))).commits[0]!.sha, sha);
  assert.deepEqual((await search(described.key.toLowerCase())).items.map(({ key }) => key), [described.key]);
});

test("nobody can pass a comment written in the app off as an assistant's", async (t) => {
  const { send, workspaceId, item, search } = await setup(t);
  const address = `/${workspaceId}/work-items/${item.id}/comments`;
  for (const forged of [{ byAssistant: true }, { assistantName: "Claude Code" }]) {
    assert.equal((await send("POST", address, { content: "Mine", ...forged })).status, 400);
  }
  assert.equal((await send("POST", address, { content: "Mine" })).status, 201);
  const { body } = await send("GET", address);
  assert.equal(body.data[0].byAssistant, false);
  assert.equal((await search("mine")).comments[0]!.byAssistant, false);
});

test("every word must be there, in any order, also as part of one and in any language", async (t) => {
  const { search, add } = await setup(t);
  const { key } = await add("Checkout rounds the fare", "कूपन दो बार लगता है");
  for (const text of ["fare checkout", "check round", "rounds कूपन", "  दो   बार "]) {
    assert.deepEqual((await search(text)).items.map((item) => item.key), [key], text);
  }
  assert.deepEqual((await search("fare coupon")).items, []);
});

test("signs that mean something to the database are only signs", async (t) => {
  const { search, add } = await setup(t);
  const percent = await add("Take 50% off");
  const underscore = await add("Rename user_id");
  await add("Rename userXid, 500 times");
  const slash = await add("Path C:\\new\\folder");
  const keys = async (text: string) => (await search(text)).items.map(({ key }) => key);

  assert.deepEqual(await keys("50%"), [percent.key]);
  assert.deepEqual(await keys("user_id"), [underscore.key]);
  assert.deepEqual(await keys("%%"), []);
  assert.deepEqual(await keys("__"), []);
  assert.deepEqual(await keys("c:\\new"), [slash.key]);
  assert.deepEqual(await keys("'; DROP TABLE"), []);
});

test("much is found, a part is answered, and it says so", async (t) => {
  const { workspaceId, item, user, search } = await setup(t);
  await prisma.comment.createMany({
    data: Array.from({ length: 21 }, (_, index) => ({
      workspaceId,
      workItemId: item.id,
      authorUserId: user.id,
      content: `Try ${index}`,
    })),
  });
  const { comments, more } = await search("try");
  assert.equal(comments.length, 20);
  assert.deepEqual(more, ["comments"]);
});

test("nobody finds what is in a workspace of others", async (t) => {
  const mine = await setup(t);
  const theirs = await setup(t);
  await theirs.add("Safari secret");
  await theirs.comment("Safari secret");
  await theirs.commit("Safari secret");
  assert.deepEqual(mine.found(await mine.search("secret")), {
    items: 0, comments: 0, notes: 0, commits: 0, decisions: 0,
  });
  assert.equal((await mine.send("GET", `/${theirs.workspaceId}/search?text=secret`)).status, 404);
});

test("an excerpt has the words without what marks them up", async (t) => {
  const { search, add, comment } = await setup(t);
  await add("Hosting", "## Steps\n\n- [x] image\n- [ ] the **privacy** page in `legal.ts`\n* 2 * 3 * 4");
  await comment("```\nprivacy --check\n```");

  const result = await search("privacy");
  assert.equal(result.items[0]!.excerpt, "Steps • image • the privacy page in legal.ts • 2 * 3 * 4");
  assert.equal(result.comments[0]!.excerpt, "privacy --check");
});

test("a search needs something to look for", async (t) => {
  const { send, workspaceId } = await setup(t);
  for (const query of ["", "?text=", "?text=a", "?text=%20%20", `?text=${"a".repeat(201)}`]) {
    assert.equal((await send("GET", `/${workspaceId}/search${query}`)).status, 400, query);
  }
});

test("an excerpt shows the place where the word is", () => {
  const long = `${"before ".repeat(60)}needle ${"after ".repeat(60)}`;
  const excerpt = excerptOf(long, ["NEEDLE"]);
  assert.match(excerpt, /^….*needle.*…$/);
  assert.ok(excerpt.length <= 222);
  assert.equal(excerptOf("short\n\n text", ["x"]), "short text");
  assert.match(excerptOf(`${"a ".repeat(300)}end`, ["end"]), /^….* end$/);
});
