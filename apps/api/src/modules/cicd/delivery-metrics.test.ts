import assert from "node:assert/strict";
import test from "node:test";

import {
  calculateDeliveryMetrics,
  type ProductionRelease,
} from "./delivery-metrics.js";

const HOUR = 60 * 60 * 1000;
const from = new Date("2026-12-01T00:00:00.000Z");
const to = new Date("2026-12-15T00:00:00.000Z");

function release(
  commitId: string,
  committedAt: string,
  deployedAt: string,
  firstDeployedAt = deployedAt,
): ProductionRelease {
  return { id: deployedAt, commitId, committedAt, deployedAt, firstDeployedAt };
}

test("delivery metrics: nothing deployed gives zero and no lead time", () => {
  assert.deepEqual(calculateDeliveryMetrics([], from, to), {
    from: from.toISOString(),
    to: to.toISOString(),
    deployments: 0,
    deploymentsPerWeek: 0,
    medianLeadTimeMs: null,
    leadTimeCommits: 0,
  });
});

test("delivery metrics: frequency is per week and lead time is the median", () => {
  const metrics = calculateDeliveryMetrics(
    [
      release("a", "2026-12-02T00:00:00Z", "2026-12-02T01:00:00Z"),
      release("b", "2026-12-03T00:00:00Z", "2026-12-03T03:00:00Z"),
      // One slow change must not drag the number up, as an average would.
      release("c", "2026-12-04T00:00:00Z", "2026-12-14T00:00:00Z"),
    ],
    from,
    to,
  );

  assert.equal(metrics.deployments, 3);
  assert.equal(metrics.deploymentsPerWeek, 1.5);
  assert.equal(metrics.medianLeadTimeMs, 3 * HOUR);
  assert.equal(metrics.leadTimeCommits, 3);
});

test("delivery metrics: an even number of commits uses the middle two", () => {
  const metrics = calculateDeliveryMetrics(
    [
      release("a", "2026-12-02T00:00:00Z", "2026-12-02T01:00:00Z"),
      release("b", "2026-12-03T00:00:00Z", "2026-12-03T02:00:00Z"),
    ],
    from,
    to,
  );

  assert.equal(metrics.medianLeadTimeMs, 1.5 * HOUR);
});

test("delivery metrics: deploying a commit again counts as a deployment, not a new lead time", () => {
  const metrics = calculateDeliveryMetrics(
    [
      release("a", "2026-12-02T00:00:00Z", "2026-12-02T01:00:00Z"),
      release("a", "2026-12-02T00:00:00Z", "2026-12-09T00:00:00Z", "2026-12-02T01:00:00Z"),
      // First reached production before the period began.
      release("old", "2026-11-01T00:00:00Z", "2026-12-10T00:00:00Z", "2026-11-02T00:00:00Z"),
    ],
    from,
    to,
  );

  assert.equal(metrics.deployments, 3);
  assert.equal(metrics.leadTimeCommits, 1);
  assert.equal(metrics.medianLeadTimeMs, HOUR);
});

test("delivery metrics: a commit dated after its deployment has no lead time", () => {
  const metrics = calculateDeliveryMetrics(
    [release("a", "2026-12-05T00:00:00Z", "2026-12-04T00:00:00Z")],
    from,
    to,
  );

  assert.equal(metrics.deployments, 1);
  assert.equal(metrics.medianLeadTimeMs, null);
});
