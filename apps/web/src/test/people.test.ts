import assert from "node:assert/strict";
import test from "node:test";

import { priorityLabel, roleLabel, sentenceCase, typeLabel } from "../services/labels.ts";
import { AVATAR_TONES, avatarTone, initialsOf } from "../services/people.ts";

test("@devforge/web: People — initials use the first and last word, or the first two letters of one", () => {
  assert.equal(initialsOf("Maya Chen"), "MC");
  assert.equal(initialsOf("Ada Augusta King"), "AK");
  assert.equal(initialsOf("  priya   nair "), "PN");
  assert.equal(initialsOf("Priya"), "PR");
  assert.equal(initialsOf("x"), "X");
});

test("@devforge/web: People — a name that is missing still gets a mark, never blank", () => {
  assert.equal(initialsOf(""), "?");
  assert.equal(initialsOf("   "), "?");
  assert.equal(initialsOf(null), "?");
  assert.equal(initialsOf(undefined), "?");
});

test("@devforge/web: People — initials do not split a character in half", () => {
  assert.equal(initialsOf("Élodie Žižek"), "ÉŽ");
  assert.equal(initialsOf("😀 Smile"), "😀S");
});

test("@devforge/web: People — a key always maps to the same tone, and every tone is reachable", () => {
  assert.equal(avatarTone("user-1"), avatarTone("user-1"));
  assert.ok(AVATAR_TONES.includes(avatarTone("anything")));

  const seen = new Set<string>();

  for (let i = 0; i < 500; i += 1) {
    seen.add(avatarTone(`user-${i}`));
  }

  assert.equal(seen.size, AVATAR_TONES.length);
});

test("@devforge/web: Labels — enum codes become readable words", () => {
  assert.equal(sentenceCase("BUG"), "Bug");
  assert.equal(sentenceCase("IN_PROGRESS"), "In progress");
  assert.equal(sentenceCase("developer"), "Developer");
  assert.equal(sentenceCase(""), "");
  assert.equal(sentenceCase(null), "");
});

test("@devforge/web: Labels — type and priority fall back to the defaults the board assumes", () => {
  assert.equal(typeLabel("FEATURE"), "Feature");
  assert.equal(typeLabel(undefined), "Task");
  assert.equal(priorityLabel("URGENT"), "Urgent");
  assert.equal(priorityLabel(undefined), "Medium");
  assert.equal(roleLabel("OWNER"), "Owner");
});
