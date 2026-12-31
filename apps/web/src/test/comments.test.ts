import assert from "node:assert/strict";
import test from "node:test";

import { commentRights, isEdited, withPosted } from "../services/comments.ts";
import type { WorkspaceRole } from "../types/api.types.ts";

test("@devforge/web: Comments — authors edit theirs, admins may also remove others'", () => {
  const rights = (userId: string | undefined, role: WorkspaceRole | undefined): string => {
    const { edit, remove } = commentRights({ authorUserId: "me" }, userId, role);
    return [edit && "edit", remove && "remove"].filter(Boolean).join(" ");
  };

  assert.equal(rights("me", "DEVELOPER"), "edit remove");
  assert.equal(rights("me", "OWNER"), "edit remove");
  assert.equal(rights("other", "DEVELOPER"), "");
  assert.equal(rights("other", "ADMIN"), "remove");
  assert.equal(rights("other", "OWNER"), "remove");
  // Someone who wrote it and was made a viewer since.
  assert.equal(rights("me", "VIEWER"), "");
  assert.equal(rights(undefined, undefined), "");
});

test("@devforge/web: Comments — only a real change counts as edited", () => {
  const createdAt = "2026-12-27T10:00:00.000Z";
  assert.equal(isEdited({ createdAt }), false);
  assert.equal(isEdited({ createdAt, updatedAt: "2026-12-27T10:00:00.004Z" }), false);
  assert.equal(isEdited({ createdAt, updatedAt: "2026-12-27T10:00:05.000Z" }), true);
});

test("a posted comment answers what others asked, not one's own question", () => {
  const comment = (id: string, authorUserId: string, rest: object = {}) => ({
    id, workspaceId: "w", workItemId: "i", authorUserId, content: id, createdAt: "2027-01-01T00:00:00Z", ...rest,
  });
  const before = [
    comment("claude's", "ada", { byAssistant: true, needsAnswer: true }),
    comment("bo's", "bo", { needsAnswer: true }),
    comment("mine", "ada", { needsAnswer: true }),
    comment("no question", "bo"),
  ];
  const after = withPosted(before, comment("answer", "ada"));
  assert.deepEqual(after.map(({ id, needsAnswer }) => [id, needsAnswer ?? false]), [
    ["claude's", false], ["bo's", false], ["mine", true], ["no question", false], ["answer", false],
  ]);
});
