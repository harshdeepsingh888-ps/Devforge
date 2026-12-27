import React, { useEffect, useState } from "react";

import { api } from "../api/api";
import { BUTTON_SECONDARY } from "../components/ui/controls";
import { formatWhen } from "../services/activity-labels";
import {
  PERIODS,
  formatDuration,
  formatPace,
  positionIn,
  type Period,
} from "../services/delivery";
import { commitHref, commitTitle } from "../services/thread-labels";
import type { DeliveryMetrics, Release } from "../types/api.types";

interface Loaded {
  days: Period;
  metrics: DeliveryMetrics;
  releases: Release[];
}

interface DeliveryProps {
  workspaceId: string;
  onOpenItem: (projectId: string, itemId: string) => void;
}

const formatDay = (iso: string): string =>
  new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });

/** What reached production in this workspace, how often, and how fast. */
export const Delivery: React.FC<DeliveryProps> = ({ workspaceId, onOpenItem }) => {
  const [days, setDays] = useState<Period>(30);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  // The last answer stays on screen while another period loads.
  useEffect(() => {
    let isCurrent = true;
    setFailed(false);

    Promise.all([
      api.getDeliveryMetrics(workspaceId, days),
      api.getReleases(workspaceId, days),
    ]).then(
      ([metrics, releases]) => isCurrent && setLoaded({ days, metrics, releases }),
      () => isCurrent && setFailed(true),
    );

    return () => {
      isCurrent = false;
    };
  }, [workspaceId, days, attempt]);

  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="flex min-h-14 shrink-0 items-center gap-6 border-b border-line px-4 pt-2 md:px-6 md:pt-3">
        <h1 className="hidden font-display text-xl md:block">Delivery</h1>
        <div role="group" aria-label="Period" className="flex gap-4 self-stretch text-sm">
          {PERIODS.map((period) => (
            <button
              key={period}
              type="button"
              onClick={() => setDays(period)}
              aria-pressed={days === period}
              className={`border-b-2 px-0.5 transition-colors ${
                days === period
                  ? "border-ink font-semibold text-ink"
                  : "border-transparent text-ink-muted hover:text-ink"
              }`}
            >
              {period} days
            </button>
          ))}
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6 md:px-6 md:py-8">
        <div className="max-w-[880px]">
          {failed ? (
            <div role="alert">
              <p className="mb-4 text-ink-secondary">Releases could not be loaded.</p>
              <button
                type="button"
                onClick={() => setAttempt((current) => current + 1)}
                className={BUTTON_SECONDARY}
              >
                Try again
              </button>
            </div>
          ) : !loaded ? (
            <p role="status" className="text-ink-muted">
              Loading releases…
            </p>
          ) : loaded.metrics.deployments === 0 ? (
            <NothingShipped days={loaded.days} onLookBack={() => setDays(90)} />
          ) : (
            <Shipped {...loaded} onOpenItem={onOpenItem} />
          )}
        </div>
      </div>
    </main>
  );
};

const NothingShipped: React.FC<{ days: Period; onLookBack: () => void }> = ({
  days,
  onLookBack,
}) => (
  <div className="max-w-[60ch]">
    <h2 className="font-display text-2xl [text-wrap:balance]">
      Nothing reached production in the last {days} days
    </h2>
    <p className="mt-3 text-ink-secondary">
      Every successful deployment to production shows up here, with the commit and
      the work it was for. Deployments are recorded through the{" "}
      <a href="/docs" className="text-ink underline underline-offset-2">
        API
      </a>
      ; no build system is connected on its own yet.
    </p>
    {days < 90 && (
      <button type="button" onClick={onLookBack} className={`${BUTTON_SECONDARY} mt-5`}>
        Look back 90 days
      </button>
    )}
  </div>
);

const Shipped: React.FC<Loaded & Pick<DeliveryProps, "onOpenItem">> = ({
  days,
  metrics,
  releases,
  onOpenItem,
}) => {
  const slowest = Math.max(...releases.map(({ leadTimeMs }) => leadTimeMs ?? 0), 1);
  const { deployments, medianLeadTimeMs, leadTimeCommits } = metrics;
  const pace = formatPace(deployments, days);

  return (
    <>
      <dl className="flex flex-wrap gap-x-14 gap-y-6">
        <div>
          <dt className="text-[13px] text-ink-muted">Released in {days} days</dt>
          <dd className="mt-1 font-display text-4xl tabular-nums">{deployments}</dd>
          {pace && <dd className="mt-1 text-[13px] text-ink-secondary">{pace}</dd>}
        </div>
        <div>
          <dt className="text-[13px] text-ink-muted">Commit to production</dt>
          <dd className="mt-1 font-display text-4xl tabular-nums">
            {medianLeadTimeMs === null ? "No data" : formatDuration(medianLeadTimeMs)}
          </dd>
          <dd className="mt-1 text-[13px] text-ink-secondary">
            {medianLeadTimeMs === null
              ? "no commit went out for the first time"
              : leadTimeCommits === 1
                ? "from 1 commit"
                : `median of ${leadTimeCommits} commits`}
          </dd>
        </div>
      </dl>

      {/* The period as one bar of metal, struck once for every release. */}
      <div aria-hidden="true" className="mt-8">
        <div className="relative h-8">
          <span className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 bg-line-strong/60" />
          {releases.map((release) => (
            <span
              key={release.id}
              className={`absolute top-0 h-8 w-1 -translate-x-1/2 ${
                release.isFirst ? "bg-cool" : "bg-ink-muted"
              }`}
              style={{ left: `${positionIn(release.deployedAt, metrics.from, metrics.to)}%` }}
            />
          ))}
        </div>
        <div className="mt-1 flex justify-between text-[13px] text-ink-muted">
          <span>{formatDay(metrics.from)}</span>
          <span>Today</span>
        </div>
      </div>

      <h2 className="mt-8 font-display text-base">Releases</h2>
      <ol className="mt-2 divide-y divide-line border-y border-line">
        {releases.map((release) => (
          <ReleaseRow
            key={release.id}
            release={release}
            slowest={slowest}
            onOpenItem={onOpenItem}
          />
        ))}
      </ol>
      {deployments > releases.length && (
        <p className="mt-3 text-[13px] text-ink-muted">
          The newest {releases.length} of {deployments} are listed.
        </p>
      )}
    </>
  );
};

const ReleaseRow: React.FC<{
  release: Release;
  slowest: number;
  onOpenItem: DeliveryProps["onOpenItem"];
}> = ({ release, slowest, onOpenItem }) => {
  const { commit, leadTimeMs, isFirst } = release;
  const href = commitHref(commit.url);
  const sha = commit.sha.slice(0, 7);

  return (
    <li className="grid gap-x-8 gap-y-2 py-4 sm:grid-cols-[minmax(0,1fr)_176px]">
      <div className="min-w-0">
        <p className="break-words font-medium">{commitTitle(commit.message)}</p>
        {commit.workItems.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => onOpenItem(item.projectId, item.id)}
            className="block max-w-full py-1 text-left text-ink-secondary underline decoration-line-strong underline-offset-4 transition-colors [overflow-wrap:anywhere] hover:text-ink hover:decoration-ink"
          >
            {item.title}
          </button>
        ))}
        <p className="mt-0.5 text-[13px] text-ink-muted">
          {href ? (
            <a
              href={href}
              target="_blank"
              rel="noreferrer"
              className="font-mono underline underline-offset-2 hover:text-ink"
            >
              {sha}
            </a>
          ) : (
            <span className="font-mono">{sha}</span>
          )}{" "}
          by {commit.authorName}
        </p>
      </div>
      <div className="text-[13px]">
        <p className="text-ink-secondary">{formatWhen(release.deployedAt)}</p>
        {leadTimeMs === null ? (
          <p className="mt-1 text-ink-muted">
            {isFirst ? "Commit date is unclear" : "Released before"}
          </p>
        ) : (
          <>
            <p className="mt-1 text-cool">{formatDuration(leadTimeMs)} from commit</p>
            <span
              aria-hidden="true"
              className="mt-1.5 block h-1 min-w-1 bg-cool"
              style={{ width: `${(leadTimeMs / slowest) * 100}%` }}
            />
          </>
        )}
      </div>
    </li>
  );
};
