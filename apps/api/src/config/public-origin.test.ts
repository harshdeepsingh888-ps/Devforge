import assert from "node:assert/strict";
import test from "node:test";

import { readPublicOrigin } from "./public-origin.js";

test("Public origin — a set value wins over Render's own, and nothing means off", () => {
  const RENDER_EXTERNAL_URL = "https://devforge.onrender.com";
  assert.equal(readPublicOrigin({}), undefined);
  assert.equal(readPublicOrigin({ PUBLIC_ORIGIN: " " }), undefined);
  assert.equal(readPublicOrigin({ RENDER_EXTERNAL_URL }), RENDER_EXTERNAL_URL);
  assert.equal(
    readPublicOrigin({ RENDER_EXTERNAL_URL, PUBLIC_ORIGIN: "https://Forge.example/" }),
    "https://forge.example",
  );
  assert.equal(readPublicOrigin({ PUBLIC_ORIGIN: "http://localhost:5173" }), "http://localhost:5173");
});

test("Public origin — refuses what would send people somewhere wrong or unprotected", () => {
  for (const PUBLIC_ORIGIN of [
    "forge.example",
    "http://forge.example",
    "https://forge.example/app",
    "https://forge.example/?a=1",
    "https://me@forge.example",
    "ftp://localhost",
  ]) {
    assert.throws(() => readPublicOrigin({ PUBLIC_ORIGIN }), /PUBLIC_ORIGIN must be/, PUBLIC_ORIGIN);
  }
});
