import assert from "node:assert/strict";
import { test } from "node:test";

import {
  projectToStartIn,
  projectsForItems,
  readItemDraft,
  writeItemDraft,
} from "../services/new-item-draft.ts";
import type { Project } from "../types/api.types.ts";

test("new item: what was begun is read back, with its project", () => {
  const draft = { title: "", description: "Line one\n\n“Two”", projectId: "p1" };
  assert.deepEqual(readItemDraft(writeItemDraft(draft)), draft);
  assert.equal(readItemDraft('{"title":"a","description":""}')?.projectId, null);
});

test("new item: an empty form leaves nothing behind", () => {
  assert.equal(writeItemDraft({ title: " ", description: "\n", projectId: "p1" }), null);
  for (const odd of [null, "", "no", "null", "[]", '{"title":1,"description":"x"}']) {
    assert.equal(readItemDraft(odd), null);
  }
});

test("new item: it starts in the first wished project that can still take it", () => {
  const project = (id: string, status: Project["status"]): Project => ({
    id,
    workspaceId: "w",
    name: id,
    status,
  });
  const open = projectsForItems([
    project("old", "ARCHIVED"),
    project("a", "ACTIVE"),
    project("b", "ACTIVE"),
  ]);

  assert.deepEqual(open.map(({ id }) => id), ["a", "b"]);
  assert.equal(projectToStartIn(open, [null, "b", "a"]), "b");
  assert.equal(projectToStartIn(open, ["old", "deleted", undefined]), "a");
  assert.equal(projectToStartIn([], ["a"]), "");
});
