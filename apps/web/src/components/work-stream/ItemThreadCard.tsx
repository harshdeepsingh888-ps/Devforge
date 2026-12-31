import React from "react";

import { api } from "../../api/api";
import { RouteLink } from "../../context/NavigateContext";
import { useLoad } from "../../hooks/useLoad";
import { formatWhen } from "../../services/activity-labels";
import {
  buildLabel,
  commitHref,
  commitTitle,
  decisionLabel,
  deploymentLabel,
  pullRequestLabel,
  type ThreadLabel,
} from "../../services/thread-labels";
import { FormattedText } from "../ui/FormattedText";
import { LinkedText } from "../ui/LinkedText";
import type { ThreadCommit, ThreadPullRequest } from "../../types/api.types";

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

const PullRequestStop: React.FC<{ pullRequest: ThreadPullRequest }> = ({ pullRequest }) => {
  const { number, title, state, authorName, openedAt, closedAt } = pullRequest;
  const href = commitHref(pullRequest.url);
  const label = pullRequestLabel(state);
  const name = `Pull request #${number}`;

  return (
    <Stop
      mark={`rounded-[2px] ${closedAt ? FILL[label.tone] : "border-2 border-ink-muted bg-page"}`}
    >
      <p className="font-medium [overflow-wrap:anywhere]">{title || "(no title)"}</p>
      <p className="text-[13px] text-ink-muted">
        {href ? (
          <a
            href={href}
            target="_blank"
            rel="noreferrer"
            className="underline underline-offset-2 hover:text-ink"
          >
            {name}
          </a>
        ) : (
          name
        )}
        {authorName && ` by ${authorName}`},{" "}
        <span className={TEXT[label.tone]}>{label.text.toLowerCase()}</span>{" "}
        {closedAt ? formatWhen(closedAt) : `since ${formatWhen(openedAt)}`}
      </p>
    </Stop>
  );
};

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
  const { data: thread, error } = useLoad(
    `${workspaceId} ${workItemId}`,
    () => api.getItemThread(workspaceId, workItemId),
    { isLive: true },
  );

  if (error) {
    return <p className="text-ink-muted">Decisions and code could not be loaded.</p>;
  }
  if (!thread) {
    return <p className="text-ink-muted">Loading decisions and code…</p>;
  }
  const pullRequests = thread.pullRequests ?? [];
  if (thread.decisions.length + pullRequests.length + thread.commits.length === 0) {
    return (
      <p className="text-ink-muted">
        No decisions, pull requests or commits are linked to this item yet.
      </p>
    );
  }

  const older = thread.commitCount - thread.commits.length;
  const olderPullRequests = (thread.pullRequestCount ?? 0) - pullRequests.length;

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
        {pullRequests.map((pullRequest) => (
          <PullRequestStop key={pullRequest.id} pullRequest={pullRequest} />
        ))}
        {thread.commits.map((commit) => (
          <CommitStops key={commit.id} commit={commit} />
        ))}
      </ol>
      {olderPullRequests > 0 && (
        <p className="mt-3 text-[13px] text-ink-muted">
          {olderPullRequests} older{" "}
          {olderPullRequests === 1 ? "pull request is" : "pull requests are"} not shown.
        </p>
      )}
      {older > 0 && (
        <p className="mt-3 text-[13px] text-ink-muted">
          {older} older {older === 1 ? "commit is" : "commits are"} not shown.
        </p>
      )}
    </>
  );
};
