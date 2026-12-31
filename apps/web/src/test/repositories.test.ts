import test from "node:test";
import assert from "node:assert/strict";

import {
  commitCountLabel,
  missedMessage,
  newWebhookPage,
  webhooksPage,
  parseGithubRepository,
} from "../services/repositories.ts";

test("@devforge/web: Repositories — every way GitHub writes a repository is understood", () => {
  for (const input of [
    "Acme/shop.js",
    "  Acme/shop.js  ",
    "Acme/shop.js/",
    "https://github.com/Acme/shop.js",
    "http://www.github.com/Acme/shop.js/",
    "github.com/Acme/shop.js",
    "https://github.com/Acme/shop.js.git",
    "https://github.com/Acme/shop.js/pull/12?tab=files#top",
    "git@github.com:Acme/shop.js.git",
    "ssh://git@github.com/Acme/shop.js.git",
  ]) {
    assert.deepEqual(
      parseGithubRepository(input),
      { name: "Acme/shop.js", url: "https://github.com/Acme/shop.js" },
      input,
    );
  }
});

test("@devforge/web: Repositories — anything else is refused", () => {
  for (const input of [
    "",
    "shop",
    "acme/",
    "/shop",
    "acme/..",
    "acme/shop/extra",
    "acme/my shop",
    "-acme/shop",
    "https://gitlab.com/acme/shop",
    "https://github.com.evil.test/acme/shop",
    "https://github.com/acme",
    "javascript:alert(1)//x",
  ]) {
    assert.equal(parseGithubRepository(input), null, input);
  }
});

test("@devforge/web: Repositories — the webhook page exists only for owner/name", () => {
  assert.equal(
    newWebhookPage({ externalId: "acme/shop" }),
    "https://github.com/acme/shop/settings/hooks/new",
  );
  assert.equal(newWebhookPage({ externalId: "4242" }), null);
  assert.equal(webhooksPage({ externalId: "acme/shop" }), "https://github.com/acme/shop/settings/hooks");
  assert.equal(webhooksPage({ externalId: "4242" }), null);
});

test("@devforge/web: Repositories — commits are counted in words", () => {
  assert.deepEqual([0, 1, 7].map(commitCountLabel), ["No commits yet", "1 commit", "7 commits"]);
  assert.equal(missedMessage(0), "Nothing was missed.");
  assert.equal(missedMessage(1), "1 commit was added or updated.");
  assert.equal(missedMessage(0, 1), "1 pull request was added or updated.");
  assert.equal(missedMessage(7, 1), "7 commits and 1 pull request were added or updated.");
});
