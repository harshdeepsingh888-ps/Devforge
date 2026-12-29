import assert from "node:assert/strict";
import test from "node:test";

import { deriveProjectKey, firstFreeKey } from "./project-key.js";

test("a project key comes from the name", () => {
  const cases: Array<[name: string, key: string]> = [
    ["Checkout Revamp", "CR"],
    ["DevForge", "DEV"],
    ["one two three four five", "OTTF"],
    ["Café Élan", "CE"],
    ["3D Viewer", "DVI"],
    ["2026 Big Launch", "BL"],
    ["X", "PRJ"],
    ["注文", "PRJ"],
    ["2026", "PRJ"],
  ];

  for (const [name, key] of cases) {
    assert.equal(deriveProjectKey(name), key, name);
  }
});

test("a taken key gets the next free number", () => {
  assert.equal(firstFreeKey("CR", new Set()), "CR");
  assert.equal(firstFreeKey("CR", new Set(["CR"])), "CR2");
  assert.equal(firstFreeKey("CR", new Set(["CR", "CR2"])), "CR3");
});
