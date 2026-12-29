import assert from "node:assert/strict";
import test from "node:test";

import { findGeneratedIds, findWorkItemKeys } from "./work-item-references.js";

test("work item keys are found wherever they stand on their own", () => {
  const cases: Array<[message: string, keys: string[]]> = [
    ["CR-42", ["CR-42"]],
    ["fix(cart): keep the coupon (chk-7)", ["CHK-7"]],
    ["CR-1, CR2-15 and CR-1 again", ["CR-1", "CR2-15"]],
    ["Merge branch 'CR-42-fix-login'", ["CR-42"]],
    ["Merge pull request #9 from me/cr-42", ["CR-42"]],
    ["Refs: CR-3\n\nAlso CR-4.", ["CR-3", "CR-4"]],
    ["XCR-42x foo-cr-42 CR-0 CR-042 CR42 CR- 4 C-1", []],
    ["CR-1234567890", []],
    ["", []],
  ];

  for (const [message, keys] of cases) {
    assert.deepEqual(findWorkItemKeys(message), keys, message);
  }
});

test("generated ids are told apart from words and commit hashes", () => {
  const cuid = "cmxyy64ff000wvoulzg2br7wl";
  const uuid = "3f2b8c1e-9d4a-4c7b-8e21-0a1b2c3d4e5f";

  assert.deepEqual(
    findGeneratedIds(
      `Reverts 02fd0d52d64594e8abe0756e277f555731444b49, see ${cuid} and ${uuid}, ${cuid}`,
    ),
    [cuid, uuid],
  );
});
