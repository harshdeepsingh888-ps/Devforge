import React, { useEffect, useState } from "react";

import { api } from "../../api/api";
import { RouteLink } from "../../context/NavigateContext";
import { formatWhen } from "../../services/activity-labels";
import {
  buildLabel,
  commitHref,
  commitTitle,
  decisionLabel,
  deploymentLabel,
  type ThreadLabel,
} from "../../services/thread-labels";
import { FormattedText } from "../ui/FormattedText";
import { LinkedText } from "../ui/LinkedText";
import type { ItemThread, ThreadCommit } from "../../types/api.types";

const TEXT: Record<ThreadLabel["tone"], string> = {
  good: "text-cool",
  bad: "text-danger",
  quiet: "text-ink-muted",
};

const FILL: Record<ThreadLabel["tone"], string> = {
  good: "bg-cool",
  bad: "bg-danger",
  quiet: "bg-line-strong",
};

/** One stop on the line. The line itself is the list's left border. */
const Stop: React.FC<{
  mark: string;
  when?: string;
  children: React.ReactNode;
}> = ({ mark, when, children }) => (
  <li className="relative pl-5">
    <span
      aria-hidden="true"
      className={`absolute -left-[5px] top-[7px] h-[9px] w-[9px] ring-4 ring-page ${mark}`}
    />
    <div className="flex flex-wrap items-baseline justify-between gap-x-3">
      <div className="min-w-0">{children}</div>
      {when && (
        <span className="shrink-0 text-[13px] text-ink-muted">{formatWhen(when)}</span>
      )}
    </div>
  </li>
);

const CommitStops: React.FC<{ commit: ThreadCommit }> = ({ commit }) => {
  const href = commitHref(commit.url);
  const sha = commit.sha.slice(0, 7);

  return (
    <>
      <Stop mark="rounded-full border-2 border-ink-muted bg-page">
        <p className="break-words font-medium">
          <LinkedText text={commitTitle(commit.message)} />
        </p>
        <p className="text-[13px] text-ink-muted">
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
          by {commit.authorName}, {formatWhen(commit.committedAt)}
        </p>
      </Stop>
      {/* Oldest first inside a commit: built, then staging, then production. */}
      {[...commit.builds].reverse().map((build) => {
        const label = buildLabel(build);
        return (
          <React.Fragment key={build.id}>
            <Stop mark={`rounded-full ${FILL[label.tone]}`} when={build.startedAt}>
              <span className={TEXT[label.tone]}>{label.text}</span>
            </Stop>
            {[...build.deployments].reverse().map((deployment) => {
              const deployed = deploymentLabel(deployment);
              return (
                <Stop
                  key={deployment.id}
                  mark={`rounded-full ${FILL[deployed.tone]}`}
                  when={deployment.deployedAt}
                >
                  <span className={TEXT[deployed.tone]}>{deployed.text}</span>
                </Stop>
              );
            })}
          </React.Fragment>
        );
      })}
    </>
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

  if (failed) {
    return <p className="text-ink-muted">Decisions and code could not be loaded.</p>;
  }
  if (!thread) {
    return <p className="text-ink-muted">Loading decisions and code…</p>;
  }
  if (thread.decisions.length === 0 && thread.commits.length === 0) {
    return (
      <p className="text-ink-muted">
        No decisions or commits are linked to this item yet.
      </p>
    );
  }

  const older = thread.commitCount - thread.commits.length;

  return (
    <>
      <ol className="ml-1 space-y-4 border-l border-line-strong/60">
        {thread.decisions.map((decision) => {
          const status = decisionLabel(decision.status);
          return (
            <Stop key={decision.id} mark="rotate-45 bg-ink">
              <p className="break-words font-medium">
                <RouteLink
                  to={{ kind: "decision", workspaceId, decisionId: decision.id }}
                  className="underline decoration-line-strong underline-offset-4 transition-colors hover:decoration-ink"
                >
                  {decision.title}
                </RouteLink>
              </p>
              <FormattedText
                text={decision.decision}
                className="mt-0.5 max-w-[68ch] text-ink-secondary"
              />
              <p className={`text-[13px] ${TEXT[status.tone]}`}>
                Decision, {status.text.toLowerCase()}
              </p>
            </Stop>
          );
        })}
        {thread.commits.map((commit) => (
          <CommitStops key={commit.id} commit={commit} />
        ))}
      </ol>
      {older > 0 && (
        <p className="mt-3 text-[13px] text-ink-muted">
          {older} older {older === 1 ? "commit is" : "commits are"} not shown.
        </p>
      )}
    </>
  );
};
