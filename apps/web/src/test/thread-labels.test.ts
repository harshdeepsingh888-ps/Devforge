import assert from "node:assert/strict";
import test from "node:test";

import {
  buildLabel,
  commitHref,
  commitTitle,
  decisionLabel,
  deploymentLabel,
  pullRequestLabel,
} from "../services/thread-labels.ts";

test("thread labels: builds and deployments read as sentences", () => {
  assert.deepEqual(buildLabel({ pipelineName: "CI", status: "FAILED" }), {
    text: "CI failed",
    tone: "bad",
  });
  assert.equal(buildLabel({ pipelineName: "", status: "SUCCESS" }).text, "Build passed");
  assert.equal(
    deploymentLabel({ environment: "PROD", status: "DEPLOYED" }).text,
    "Deployed to production",
  );
  assert.equal(
    deploymentLabel({ environment: "STAGING", status: "ROLLED_BACK" }).tone,
    "bad",
  );
});

test("thread labels: a pull request says whether it went in", () => {
  assert.deepEqual(
    ["OPEN", "DRAFT", "MERGED", "CLOSED", "IN_QUEUE"].map((state) => pullRequestLabel(state).text),
    ["Open", "Draft", "Merged", "Closed without merging", "in queue"],
  );
});

test("thread labels: a status this version does not know is not printed raw", () => {
  assert.equal(decisionLabel("UNDER_REVIEW").text, "under review");
  assert.equal(buildLabel({ pipelineName: "CI", status: "TIMED_OUT" }).text, "CI timed out");
  assert.equal(
    deploymentLabel({ environment: "QA", status: "IN_PROGRESS" }).text,
    "qa: in progress",
  );
});

test("thread labels: a commit shows the first line of its message", () => {
  assert.equal(commitTitle("Fix the total\n\nLong story."), "Fix the total");
  assert.equal(commitTitle(""), "(no message)");
});

test("thread labels: only web addresses become links", () => {
  assert.equal(commitHref("https://example.com/c/1"), "https://example.com/c/1");
  for (const url of ["javascript:alert(1)", " JavaScript:alert(1)", "data:text/html,x", "", "nope"]) {
    assert.equal(commitHref(url), null, url);
  }
});
