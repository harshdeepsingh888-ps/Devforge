import assert from "node:assert/strict";
import test from "node:test";

import { buildDemoStack } from "../demo/demo.test-support.js";
import type { WorkspaceRole } from "../workspaces/workspace.types.js";

const TEXT = { context: "Why", decision: "What", consequences: "So" };

async function setUp() {
  const stack = buildDemoStack();
  const mine = await stack.demoService.start();
  const theirs = await stack.demoService.start();

  const call = (
    method: "GET" | "POST" | "PATCH" | "DELETE",
    path: string,
    payload?: object,
    token: string | null = mine.accessToken,
  ) =>
    stack.app.inject({
      method,
      url: `/api/workspaces/${mine.workspaceId}/${path}`,
      ...(token && { headers: { authorization: `Bearer ${token}` } }),
      ...(payload && { payload }),
    });

  const propose = async (title: string): Promise<string> => {
    const response = await call("POST", "adrs", { title, ...TEXT });
    assert.equal(response.statusCode, 201);
    return response.json().data.id;
  };

  const become = (role: WorkspaceRole) =>
    stack.workspaceRepository.updateMemberRole(mine.workspaceId, mine.user.id, role);

  // A workspace always keeps an owner, so a teammate becomes one too.
  const teammate = (await stack.workspaceRepository.listMemberships(mine.workspaceId)).find(
    ({ userId }) => userId !== mine.user.id,
  );
  await stack.workspaceRepository.updateMemberRole(mine.workspaceId, teammate!.userId, "OWNER");

  return { ...stack, mine, theirs, call, propose, become };
}

test("decisions: the list is newest first, has no long text, and stays inside the workspace", async (t) => {
  const { app, call, propose, theirs } = await setUp();
  t.after(() => app.close());

  const id = await propose("  The newest  ");
  const response = await call("GET", "adrs");
  assert.equal(response.statusCode, 200);

  const list = response.json().data;
  assert.equal(list.length, 4, "the demo's three and the new one, not the other demo's");
  assert.equal(list[0].id, id);
  assert.equal(list[0].title, "The newest");
  assert.equal(list[0].status, "PROPOSED");
  assert.equal("decision" in list[0], false);

  assert.equal((await call("GET", "adrs", undefined, null)).statusCode, 401);
  assert.equal((await call("GET", "adrs", undefined, theirs.accessToken)).statusCode, 404);
});

test("decisions: a decision names the work it explains, and a link can be taken back", async (t) => {
  const { app, call, propose, mine, theirs, workItemRepository } = await setUp();
  t.after(() => app.close());

  const [item] = await workItemRepository.findByWorkspace(mine.workspaceId);
  const [foreign] = await workItemRepository.findByWorkspace(theirs.workspaceId);
  const id = await propose("Linked");
  const link = (workItemId: string) =>
    call("POST", "architecture/links/adr-work-item", { adrId: id, workItemId });

  assert.equal((await link(item!.id)).statusCode, 201);
  assert.equal((await link(foreign!.id)).statusCode, 404);
  assert.deepEqual((await call("GET", `adrs/${id}`)).json().data.workItems, [
    { id: item!.id, projectId: item!.projectId, title: item!.title },
  ]);

  assert.equal((await call("DELETE", `adrs/${id}/work-items/${item!.id}`)).statusCode, 204);
  assert.equal((await call("DELETE", `adrs/${id}/work-items/${item!.id}`)).statusCode, 404);
  assert.deepEqual((await call("GET", `adrs/${id}`)).json().data.workItems, []);
});

test("decisions: an accepted decision can be retired but never reopened or rewritten", async (t) => {
  const { app, call, propose } = await setUp();
  t.after(() => app.close());
  const move = async (id: string, to: string) =>
    (await call("POST", `adrs/${id}/${to}`)).statusCode;
  const rewrite = async (id: string) =>
    (await call("PATCH", `adrs/${id}`, { decision: "Something else" })).statusCode;

  const accepted = await propose("Accepted");
  assert.equal(await move(accepted, "deprecate"), 409, "not in use yet");
  assert.equal(await rewrite(accepted), 200);
  assert.equal(await move(accepted, "accept"), 200);
  assert.equal(await move(accepted, "accept"), 409);
  assert.equal(await move(accepted, "reject"), 409);
  assert.equal(await rewrite(accepted), 409);
  assert.equal(await move(accepted, "deprecate"), 200);
  assert.equal(await rewrite(accepted), 409, "this used to be allowed");
  assert.equal(await move(accepted, "accept"), 409, "and so did this");

  const rejected = await propose("Rejected");
  assert.equal(await move(rejected, "reject"), 200);
  assert.equal(await move(rejected, "accept"), 409);
  assert.equal(await move(rejected, "deprecate"), 409);

  const refused = await call("POST", `adrs/${rejected}/accept`);
  assert.equal(refused.json().message, "This decision is rejected, so it cannot be accepted.");
});

test("decisions: viewers read, developers write, admins decide", async (t) => {
  const { app, call, propose, become, mine, workItemRepository } = await setUp();
  t.after(() => app.close());
  const id = await propose("Who may");
  const [item] = await workItemRepository.findByWorkspace(mine.workspaceId);
  const status = async (...args: Parameters<typeof call>) => (await call(...args)).statusCode;

  await become("VIEWER");
  assert.equal(await status("GET", "adrs"), 200);
  assert.equal(await status("GET", `adrs/${id}`), 200);
  assert.equal(await status("POST", "adrs", { title: "No", ...TEXT }), 403);
  assert.equal(await status("PATCH", `adrs/${id}`, { title: "No" }), 403);
  assert.equal(await status("DELETE", `adrs/${id}/work-items/${item!.id}`), 403);

  await become("DEVELOPER");
  assert.equal(await status("PATCH", `adrs/${id}`, { title: "Yes" }), 200);
  assert.equal(await status("POST", `adrs/${id}/accept`), 403);
  assert.equal(await status("POST", `adrs/${id}/reject`), 403);

  await become("ADMIN");
  assert.equal(await status("POST", `adrs/${id}/accept`), 200);
});

test("decisions: blank and oversized text is refused", async (t) => {
  const { app, call, propose } = await setUp();
  t.after(() => app.close());
  const id = await propose("Fine");

  // The longest text the schema allows has to fit through the size limit too.
  const long = "अ".repeat(8_000);
  const full = { context: long, decision: long, consequences: long };
  assert.equal((await call("POST", "adrs", { title: "Long", ...full })).statusCode, 201);
  assert.equal((await call("PATCH", `adrs/${id}`, full)).statusCode, 200);

  for (const bad of [{ title: "   " }, { title: "x".repeat(256) }, { context: "\n" }, { decision: "x".repeat(8_001) }]) {
    assert.equal((await call("POST", "adrs", { title: "Ok", ...TEXT, ...bad })).statusCode, 400);
    assert.equal((await call("PATCH", `adrs/${id}`, bad)).statusCode, 400);
  }
});
