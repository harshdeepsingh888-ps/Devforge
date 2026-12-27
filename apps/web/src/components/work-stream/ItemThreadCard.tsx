import React, { useEffect, useState } from "react";

import { api } from "../../api/api";
import { formatWhen } from "../../services/activity-labels";
import {
  buildLabel,
  commitHref,
  commitTitle,
  decisionLabel,
  deploymentLabel,
  type ThreadLabel,
} from "../../services/thread-labels";
import type { ItemThread, ThreadCommit } from "../../types/api.types";

const TONES: Record<ThreadLabel["tone"], string> = {
  good: "text-accent",
  bad: "text-rose-600 dark:text-rose-400",
  quiet: "text-ink-muted",
};

const DOTS: Record<ThreadLabel["tone"], string> = {
  good: "bg-accent",
  bad: "bg-rose-500",
  quiet: "bg-line-strong",
};

const Step: React.FC<{ label: ThreadLabel; when: string }> = ({
  label,
  when,
}) => (
  <li className="flex items-baseline justify-between gap-2">
    <span className={`flex items-baseline gap-2 ${TONES[label.tone]}`}>
      <span
        aria-hidden="true"
        className={`h-1.5 w-1.5 shrink-0 -translate-y-px rounded-full ${DOTS[label.tone]}`}
      />
      {label.text}
    </span>
    <span className="shrink-0 text-ink-muted">{formatWhen(when)}</span>
  </li>
);

const Commit: React.FC<{ commit: ThreadCommit }> = ({ commit }) => {
  const href = commitHref(commit.url);
  const sha = commit.sha.slice(0, 7);

  return (
    <li className="border-t border-line-soft py-3 first:border-t-0 first:pt-0 last:pb-0">
      <p className="break-words font-semibold text-ink">
        {commitTitle(commit.message)}
      </p>
      <p className="mt-0.5 text-ink-muted">
        {href ? (
          <a
            href={href}
            target="_blank"
            rel="noreferrer"
            className="font-mono text-ink-secondary underline underline-offset-2 hover:text-ink"
          >
            {sha}
          </a>
        ) : (
          <span className="font-mono">{sha}</span>
        )}{" "}
        by {commit.authorName}, {formatWhen(commit.committedAt)}
      </p>

      {commit.builds.length > 0 && (
        <ul className="mt-2 space-y-1">
          {/* Oldest first inside a commit: built, then staging, then production. */}
          {[...commit.builds].reverse().map((build) => (
            <React.Fragment key={build.id}>
              <Step label={buildLabel(build)} when={build.startedAt} />
              {[...build.deployments].reverse().map((deployment) => (
                <Step
                  key={deployment.id}
                  label={deploymentLabel(deployment)}
                  when={deployment.deployedAt}
                />
              ))}
            </React.Fragment>
          ))}
        </ul>
      )}
    </li>
  );
};

/** What is behind a work item: why, which code, and where that code runs. */
export const ItemThreadCard: React.FC<{
  workspaceId: string;
  workItemId: string;
}> = ({ workspaceId, workItemId }) => {
  const [thread, setThread] = useState<ItemThread | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let isCurrent = true;
    setThread(null);
    setFailed(false);

    api.getItemThread(workspaceId, workItemId).then(
      (loaded) => isCurrent && setThread(loaded),
      () => isCurrent && setFailed(true),
    );

    return () => {
      isCurrent = false;
    };
  }, [workspaceId, workItemId]);

  const older = thread ? thread.commitCount - thread.commits.length : 0;

  return (
    <section
      aria-label="Decisions and code"
      className="space-y-4 rounded-2xl border border-line bg-card p-4 text-xs shadow-xs"
    >
      {failed && (
        <p className="text-ink-muted">Decisions and code could not be loaded.</p>
      )}
      {!failed && !thread && <p className="text-ink-muted">Loading decisions and code…</p>}

      {thread && thread.decisions.length === 0 && thread.commits.length === 0 && (
        <p className="text-ink-muted">No decisions or commits are linked to this item yet.</p>
      )}

      {thread && thread.decisions.length > 0 && (
        <div>
          <h3 className="mb-2 font-semibold text-ink-muted">
            Decisions ({thread.decisions.length})
          </h3>
          <ul className="space-y-3">
            {thread.decisions.map((decision) => {
              const status = decisionLabel(decision.status);
              return (
                <li key={decision.id}>
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="min-w-0 break-words font-semibold text-ink">
                      {decision.title}
                    </p>
                    <span className={`shrink-0 ${TONES[status.tone]}`}>{status.text}</span>
                  </div>
                  <p className="mt-1 whitespace-pre-wrap break-words leading-relaxed text-ink-secondary">
                    {decision.decision}
                  </p>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {thread && thread.commits.length > 0 && (
        <div>
          <h3 className="mb-2 font-semibold text-ink-muted">
            Commits ({thread.commitCount})
          </h3>
          <ul>
            {thread.commits.map((commit) => (
              <Commit key={commit.id} commit={commit} />
            ))}
          </ul>
          {older > 0 && (
            <p className="mt-2 text-ink-muted">
              {older} older {older === 1 ? "commit is" : "commits are"} not shown.
            </p>
          )}
        </div>
      )}
    </section>
  );
};
