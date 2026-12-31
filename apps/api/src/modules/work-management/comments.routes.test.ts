import assert from "node:assert/strict";
import test from "node:test";

import { buildDemoStack } from "../demo/demo.test-support.js";
import type { WorkspaceRole } from "../workspaces/workspace.types.js";

test("comments: authors change their own, admins may remove any, blank text is refused", async (t) => {
  const { app, demoService, workItemRepository, commentRepository, workspaceRepository } =
    buildDemoStack();
  t.after(() => app.close());

  const { workspaceId, accessToken, user } = await demoService.start();
  const members = await workspaceRepository.listMemberships(workspaceId);
  const teammate = members.find(({ userId }) => userId !== user.id)!;
  // A workspace always keeps an owner, so that the visitor can step down.
  await workspaceRepository.updateMemberRole(workspaceId, teammate.userId, "OWNER");
  const [item] = await workItemRepository.findByWorkspace(workspaceId);

  const call = async (method: "POST" | "PATCH" | "DELETE", path: string, content?: string) =>
    (
      await app.inject({
        method,
        url: `/api/workspaces/${workspaceId}/${path}`,
        headers: { authorization: `Bearer ${accessToken}` },
        ...(content !== undefined && { payload: { content } }),
      })
    ).statusCode;
  const add = async (authorUserId: string): Promise<string> =>
    (
      await commentRepository.create({
        workspaceId,
        workItemId: item!.id,
        authorUserId,
        content: "First",
        byAssistant: false,
        assistantName: null, needsAnswer: false,
      })
    ).id;
  const become = (role: WorkspaceRole) =>
    workspaceRepository.updateMemberRole(workspaceId, user.id, role);

  const mine = await add(user.id);
  const theirs = await add(teammate.userId);

  // Not even an owner puts words in someone's mouth.
  assert.equal(await call("PATCH", `comments/${theirs}`, "Changed"), 403);

  await become("DEVELOPER");
  assert.equal(await call("PATCH", `comments/${mine}`, "  Changed  "), 200);
  assert.equal((await commentRepository.findById(workspaceId, mine))?.content, "Changed");
  assert.equal(await call("DELETE", `comments/${theirs}`), 403);

  for (const bad of ["", "  \n ", "x".repeat(5_001)]) {
    assert.equal(await call("PATCH", `comments/${mine}`, bad), 400);
    assert.equal(await call("POST", `work-items/${item!.id}/comments`, bad), 400);
  }

  await become("VIEWER");
  assert.equal(await call("PATCH", `comments/${mine}`, "Again"), 403);
  assert.equal(await call("DELETE", `comments/${mine}`), 403);

  await become("ADMIN");
  assert.equal(await call("DELETE", `comments/${theirs}`), 204);
  assert.equal(await call("DELETE", `comments/${mine}`), 204);
  assert.equal(await call("DELETE", `comments/${mine}`), 404);
});
