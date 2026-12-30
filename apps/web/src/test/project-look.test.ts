import assert from "node:assert/strict";
import { test } from "node:test";

import { NO_FILTERS } from "../services/board.ts";
import { readLook, writeLook } from "../services/project-look.ts";

test("look: the plain board needs no query", () => {
  assert.equal(writeLook({ view: "BOARD", filters: NO_FILTERS }), "");
  assert.deepEqual(readLook(""), { view: "BOARD", filters: NO_FILTERS });
});

test("look: what is written is read back", () => {
  const look = {
    view: "LIST",
    filters: {
      text: "coupon, 50% & más?",
      types: ["TASK", "BUG"],
      priorities: ["HIGH", "URGENT"],
      assignees: ["cm1", "unassigned"],
    },
  } as const;
  assert.deepEqual(readLook(writeLook(look)), look);
  assert.equal(
    writeLook({ view: "LIST", filters: { ...NO_FILTERS, types: ["TASK", "BUG"] } }),
    "?view=list&type=task,bug",
  );
});

test("look: what an address makes up is left out", () => {
  assert.deepEqual(readLook("?view=calendar&type=story,bug,&priority=&assignee=,,&other=1"), {
    view: "BOARD",
    filters: { ...NO_FILTERS, types: ["BUG"] },
  });
});
