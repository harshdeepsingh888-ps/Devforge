import assert from "node:assert/strict";
import test from "node:test";

import { readDemoSwitch } from "./demo-switch.js";

test("the demo is on for true, however it was typed", () => {
  for (const value of ["true", "True", "TRUE", " true ", "true\n", '"true"', "'true'"]) {
    assert.equal(readDemoSwitch({ DEMO_ENABLED: value }).enabled, true, JSON.stringify(value));
  }
});

test("anything else leaves it off", () => {
  for (const value of ["", "false", "1", "yes", "truely", "not true", '"true', "true'"]) {
    const { enabled, message } = readDemoSwitch({ DEMO_ENABLED: value });
    assert.equal(enabled, false, JSON.stringify(value));
    assert.equal(message, "The demo is off: DEMO_ENABLED is set, but not to true.");
  }
  assert.equal(readDemoSwitch({}).message, "The demo is off: DEMO_ENABLED is not set.");
});

test("a wrongly written name is pointed out, but does not switch it on", () => {
  // Not on Windows, where a real environment ignores case; this is a plain object.
  for (const name of ["demo_enabled", "DEMO_ENABLED ", "DEMO-ENABLED"]) {
    const { enabled, message } = readDemoSwitch({ [name]: "true" });
    assert.equal(enabled, false);
    assert.ok(message.includes(`"${name}"`));
  }
});
