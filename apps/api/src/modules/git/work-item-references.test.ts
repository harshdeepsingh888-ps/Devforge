import assert from "node:assert/strict";
import test from "node:test";

import {
  findClosedItemKeys,
  findGeneratedIds,
  findPullRequestItemKeys,
  findWorkItemKeys,
} from "./work-item-references.js";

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

test("only a word that says finished, right before a key, finishes an item", () => {
  const cases: Array<[message: string, keys: string[]]> = [
    ["closes CR-42", ["CR-42"]],
    ["feat: keep the coupon\n\nCloses: cr-42", ["CR-42"]],
    ["Keep the coupon, fixes CR-42.", ["CR-42"]],
    ["resolved CR-1, CR-2 and CR-3; see CR-4", ["CR-1", "CR-2", "CR-3"]],
    ["fixed CR-1 and closed CR-9", ["CR-1", "CR-9"]],
    ["fix the coupon (CR-42)", []],
    ["fix(cart): CR-42 keep it", []],
    ["fix: CR-42 on Safari", []],
    ["fix CR-42 on Safari", []],
    ["wip: marker turns, wrong on Safari (RA-5)", []],
    ["closes the door on CR-42", []],
    ["discloses CR-42 and half-closes CR-43", []],
    ["closes CR-42-fix-login", []],
    ['Revert "Keep the coupon, closes CR-42"', []],
    ["", []],
  ];

  for (const [message, keys] of cases) {
    assert.deepEqual(findClosedItemKeys(message), keys, message);
  }
  // Written to be slow to read. It must not hold up the server.
  const startedAt = performance.now();
  findClosedItemKeys("closes " + "CR-1 and ".repeat(50_000));
  findClosedItemKeys("closes" + " ".repeat(200_000));
  assert.ok(performance.now() - startedAt < 2_000);
});

test("a pull request names items in its title, branch and description", () => {
  const read = (title: string, branch = "", body = "") =>
    findPullRequestItemKeys({ title, branch, body });

  assert.deepEqual(read("Coupon (cr-1)", "lee/CR-2-coupon", "See CR-3\n<!-- CR-4 --> CR-1"), ["CR-1", "CR-2", "CR-3"]);
  assert.deepEqual(read("Work", "main", "text <!-- never closed CR-4"), []);
  assert.equal(read(Array.from({ length: 80 }, (_, at) => `CR-${at + 1}`).join(" ")).length, 50);

  const startedAt = performance.now();
  read("Work", "", "<!-- ".repeat(400_000));
  read("Work", "", "<!-- a -->".repeat(200_000));
  assert.ok(performance.now() - startedAt < 2_000);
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
