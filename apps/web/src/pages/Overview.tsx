import React, { useEffect, useState } from "react";

import { api } from "../api/api";
import { BUTTON_SECONDARY } from "../components/ui/controls";
import { RouteLink } from "../context/NavigateContext";
import { withoutMarks } from "../services/formatted-text";
import { daysAgo, signature } from "../services/standing";
import type { ProjectGlance, WorkspaceOverview } from "../types/api.types";

/** Where every project was left, for someone who does not know which to open. */
export const Overview: React.FC<{ workspaceId: string }> = ({ workspaceId }) => {
  const [overview, setOverview] = useState<WorkspaceOverview | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let isCurrent = true;
    setFailed(false);

    api.getOverview(workspaceId).then(
      (loaded) => isCurrent && setOverview(loaded),
      () => isCurrent && setFailed(true),
    );

    return () => {
      isCurrent = false;
    };
  }, [workspaceId, attempt]);

  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="hidden min-h-14 shrink-0 items-center border-b border-line px-6 pt-3 md:flex">
        <h1 className="font-display text-xl">Overview</h1>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6 md:px-6 md:py-8">
        <div className="max-w-[760px]">
          {failed ? (
            <div role="alert">
              <p className="mb-4 text-ink-secondary">The projects could not be loaded.</p>
              <button
                type="button"
                onClick={() => setAttempt((current) => current + 1)}
                className={BUTTON_SECONDARY}
              >
                Try again
              </button>
            </div>
          ) : !overview ? (
            <p role="status" className="text-ink-muted">
              Loading the projects…
            </p>
          ) : overview.projects.length === 0 ? (
            <div className="max-w-[60ch]">
              <h2 className="font-display text-2xl">No project is open</h2>
              <p className="mt-3 text-ink-secondary">
                Projects appear here with how far they are and where they were left.
              </p>
            </div>
          ) : (
            <>
              <ul className="divide-y divide-line border-y border-line">
                {overview.projects.map((project) => (
                  <li key={project.id} className="py-5">
                    <Glance project={project} workspaceId={workspaceId} />
                  </li>
                ))}
              </ul>
              {overview.projectCount > overview.projects.length && (
                <p className="mt-3 text-[13px] text-ink-muted">
                  {overview.projects.length} of {overview.projectCount} projects are listed.
                </p>
              )}
            </>
          )}
        </div>
      </div>
    </main>
  );
};

const Glance: React.FC<{ project: ProjectGlance; workspaceId: string }> = ({
  project: { id: projectId, name, counts, lastActivityAt, note, stoppedAt },
  workspaceId,
}) => (
  <>
    <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
      <h2 className="min-w-0 font-display text-lg leading-snug [overflow-wrap:anywhere]">
        <RouteLink to={{ kind: "project-standing", workspaceId, projectId }} className="hover:underline">
          {name}
        </RouteLink>
      </h2>
      {lastActivityAt && (
        <p className="shrink-0 text-[13px] text-ink-muted">Last activity {daysAgo(lastActivityAt)}</p>
      )}
    </div>

    {counts.total > 0 ? (
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
        <div className="h-1 w-40 overflow-hidden rounded-full bg-subtle" aria-hidden="true">
          <div
            className="h-full bg-ink-muted"
            style={{ width: `${(counts.done / counts.total) * 100}%` }}
          />
        </div>
        <p className="text-[13px] text-ink-secondary">
          {counts.done} of {counts.total} done, {counts.doing} in progress
        </p>
      </div>
    ) : (
      <p className="mt-1 text-[13px] text-ink-secondary">No items yet.</p>
    )}

    {note && (
      <div className="mt-3">
        <p className="line-clamp-3 whitespace-pre-line [overflow-wrap:anywhere]">
          {withoutMarks(note.text)}
        </p>
        <p className="mt-1 text-[13px] text-ink-muted">
          {signature(note)}, {daysAgo(note.at)}.{note.isOutdated && " Work went on after this note."}
        </p>
      </div>
    )}
    {stoppedAt && (
      <p className="mt-3 text-[13px] text-ink-muted">
        Worked on last:{" "}
        <RouteLink
          to={{ kind: "work-item", workspaceId, projectId, itemId: stoppedAt.id }}
          className="text-ink-secondary [overflow-wrap:anywhere] hover:text-ink hover:underline"
        >
          {stoppedAt.key} {stoppedAt.title}
        </RouteLink>
      </p>
    )}
  </>
);
