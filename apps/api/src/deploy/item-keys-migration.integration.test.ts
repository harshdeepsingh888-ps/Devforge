import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";

import pg from "pg";

import { deriveProjectKey } from "../modules/projects/project-key.js";

// CI applies migrations to an empty database, which says nothing about how one
// treats rows that are already there. This builds the schema as it was before
// item keys, fills it, and then runs the item keys migration over it. All of it
// happens in a schema of its own that is dropped at the end. (Not in a
// transaction to roll back: an earlier migration has a COMMIT in it.)

const MIGRATION = "20261222180000_item_keys";
const migrations = fileURLToPath(
  new URL("../../prisma/migrations/", import.meta.url),
);
const sqlOf = (name: string): string =>
  readFileSync(`${migrations}${name}/migration.sql`, "utf8");

test("the item keys migration gives existing projects and items their keys", async () => {
  const schema = `item_keys_test_${randomBytes(6).toString("hex")}`;
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();

  try {
    await client.query(`CREATE SCHEMA ${schema}`);
    await client.query(`SET search_path TO ${schema}`);

    const earlier = readdirSync(migrations)
      .filter((name) => /^\d/.test(name) && name < MIGRATION)
      .sort();
    for (const name of earlier) {
      await client.query(sqlOf(name));
    }

    await client.query(`
      INSERT INTO "User" ("id", "email", "passwordHash", "displayName", "updatedAt")
        VALUES ('u', 'u@example.test', 'x', 'U', now());
      INSERT INTO "Workspace" ("id", "name", "slug", "updatedAt")
        VALUES ('w1', 'One', 'one', now()), ('w2', 'Two', 'two', now());
      INSERT INTO "Workflow" ("id", "workspaceId", "name", "updatedAt")
        VALUES ('wf', 'w1', 'Default', now());
      INSERT INTO "WorkflowState" ("id", "workflowId", "name", "position", "updatedAt")
        VALUES ('s', 'wf', 'Todo', 0, now());
    `);

    // id, workspace, name, expected key. Created in this order.
    const projects: Array<[string, string, string, string]> = [
      ["p1", "w1", "Checkout Revamp", "CR"],
      ["p2", "w1", "Checkout Revamp", "CR2"],
      ["p3", "w1", "Customer Research", "CR3"],
      ["p4", "w2", "Checkout Revamp", "CR"],
      ["p5", "w1", "注文", "PRJ"],
      ["p6", "w1", "  ", "PRJ2"],
      ["p7", "w1", "Café Élan", "CE"],
      ["p8", "w1", "3D Viewer", "DVI"],
      ["p9", "w1", "2026 big launch", "BL"],
      ["p10", "w1", "one two three four five", "OTTF"],
      ["p11", "w1", "DevForge", "DEV"],
    ];
    for (const [index, [id, workspaceId, name]] of projects.entries()) {
      await client.query(
        `INSERT INTO "Project" ("id", "workspaceId", "name", "createdAt", "updatedAt")
         VALUES ($1, $2, $3, timestamp '2026-01-01' + $4 * interval '1 minute', now())`,
        [id, workspaceId, name, index],
      );
    }

    // Inserted out of order; two of them share a creation time.
    const items: Array<[string, string, number]> = [
      ["i-late", "p1", 30],
      ["i-early", "p1", 10],
      ["i-same-b", "p1", 20],
      ["i-same-a", "p1", 20],
      ["i-other", "p2", 5],
    ];
    for (const [id, projectId, minute] of items) {
      await client.query(
        `INSERT INTO "WorkItem" ("id", "workspaceId", "projectId", "type", "title", "workflowId", "workflowStateId", "reporterUserId", "createdAt", "updatedAt")
         VALUES ($1, 'w1', $2, 'TASK', $1, 'wf', 's', 'u', timestamp '2026-01-01' + $3 * interval '1 minute', now())`,
        [id, projectId, minute],
      );
    }

    await client.query(sqlOf(MIGRATION));

    const keys = await client.query<{ id: string; key: string; last: number }>(
      `SELECT "id", "key", "lastItemNumber" AS "last" FROM "Project"`,
    );
    const byId = new Map(keys.rows.map((row) => [row.id, row]));
    for (const [id, , name, key] of projects) {
      assert.equal(byId.get(id)?.key, key, name);
      // The SQL and the TypeScript rules have to agree.
      assert.equal(key.replace(/\d+$/, ""), deriveProjectKey(name), name);
    }

    const numbers = await client.query<{ id: string; number: number }>(
      `SELECT "id", "number" FROM "WorkItem" ORDER BY "projectId", "number"`,
    );
    assert.deepEqual(
      numbers.rows.map((row) => [row.id, row.number]),
      [
        ["i-early", 1],
        ["i-same-a", 2],
        ["i-same-b", 3],
        ["i-late", 4],
        ["i-other", 1],
      ],
    );

    // The next item continues after the existing ones; an empty project starts at 1.
    assert.equal(byId.get("p1")?.last, 4);
    assert.equal(byId.get("p2")?.last, 1);
    assert.equal(byId.get("p3")?.last, 0);
  } finally {
    try {
      await client.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    } finally {
      await client.end();
    }
  }
});
