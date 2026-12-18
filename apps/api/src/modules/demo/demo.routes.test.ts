import assert from "node:assert/strict";
import test from "node:test";

import { buildDemoStack } from "./demo.test-support.js";

async function startDemo(app: ReturnType<typeof buildDemoStack>["app"]) {
  return app.inject({ method: "POST", url: "/api/demo/sessions" });
}

test("POST /api/demo/sessions answers 201 with a session that works against the API", async (t) => {
  const { app } = buildDemoStack();
  t.after(() => app.close());

  const response = await startDemo(app);

  assert.equal(response.statusCode, 201);
  const body = response.json() as {
    user: { id: string; email: string; displayName: string };
    accessToken: string;
    refreshToken: string;
    workspaceId: string;
    projectId: string;
  };
  assert.ok(body.accessToken);
  assert.ok(body.refreshToken);
  assert.match(body.user.email, /@demo\.devforge\.test$/);
  assert.equal("passwordHash" in body.user, false);

  const workspaces = await app.inject({
    method: "GET",
    url: "/api/workspaces",
    headers: { authorization: `Bearer ${body.accessToken}` },
  });
  assert.equal(workspaces.statusCode, 200);
  const listed = (workspaces.json() as { data: Array<{ id: string }> }).data;
  assert.ok(listed.some((workspace) => workspace.id === body.workspaceId));

  const items = await app.inject({
    method: "GET",
    url: `/api/workspaces/${body.workspaceId}/projects/${body.projectId}/work-items`,
    headers: { authorization: `Bearer ${body.accessToken}` },
  });
  assert.equal(items.statusCode, 200);
  assert.ok((items.json() as { data: unknown[] }).data.length > 5);
});

test("a demo address cannot be logged into: it answers 401, not an error", async (t) => {
  const { app } = buildDemoStack();
  t.after(() => app.close());

  const started = (await startDemo(app)).json() as { user: { email: string } };

  const login = await app.inject({
    method: "POST",
    url: "/api/auth/login",
    payload: { email: started.user.email, password: "any-password-at-all" },
  });

  assert.equal(login.statusCode, 401);
});

test("one address may start only a few demos an hour: the next gets 429", async (t) => {
  const { app } = buildDemoStack({ demoMaxPerAddressPerHour: 2 });
  t.after(() => app.close());

  assert.equal((await startDemo(app)).statusCode, 201);
  assert.equal((await startDemo(app)).statusCode, 201);
  assert.equal((await startDemo(app)).statusCode, 429);
});

test("the service's own hourly cap answers 429 with a readable message", async (t) => {
  const { app } = buildDemoStack({ demo: { maxDemosPerHour: 1 } });
  t.after(() => app.close());

  assert.equal((await startDemo(app)).statusCode, 201);
  const refused = await startDemo(app);

  assert.equal(refused.statusCode, 429);
  const body = refused.json() as { error: string; message: string };
  assert.equal(body.error, "DEMO_RATE_LIMITED");
  assert.match(body.message, /try again/i);
});

test("a full demo answers 503", async (t) => {
  const { app } = buildDemoStack({ demo: { maxLiveDemos: 1 } });
  t.after(() => app.close());

  assert.equal((await startDemo(app)).statusCode, 201);
  const refused = await startDemo(app);

  assert.equal(refused.statusCode, 503);
  assert.equal((refused.json() as { error: string }).error, "DEMO_UNAVAILABLE");
});

test("with the demo switched off the route does not exist", async (t) => {
  const { app } = buildDemoStack({ demoEnabled: false });
  t.after(() => app.close());

  assert.equal((await startDemo(app)).statusCode, 404);
});
