import React, { useEffect, useState } from "react";

import { api } from "../api/api";
import { ProjectNoteForm } from "../components/work-stream/ProjectNoteForm";
import { ProjectTabs } from "../components/work-stream/ProjectTabs";
import { ItemKey, PriorityMark, TypeMark } from "../components/ui/WorkItemMarks";
import { BUTTON_SECONDARY } from "../components/ui/controls";
import { RouteLink } from "../context/NavigateContext";
import { formatWhen } from "../services/activity-labels";
import { daysAgo, signature, splitByTrace } from "../services/standing";
import { commitHref, commitTitle, decisionLabel } from "../services/thread-labels";
import type {
  OpenWork,
  Project,
  ProjectStanding as Standing,
  RecentEntry,
  StandingCommit,
  StandingItem,
  Workspace,
} from "../types/api.types";

interface ProjectStandingProps {
  workspace: Workspace;
  project: Project;
}

/** Where a project was left, for someone who comes back to it. */
export const ProjectStanding: React.FC<ProjectStandingProps> = ({ workspace, project }) => {
  const [standing, setStanding] = useState<Standing | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let isCurrent = true;
    setFailed(false);

    api.getProjectStanding(workspace.id, project.id).then(
      (loaded) => isCurrent && setStanding(loaded),
      () => isCurrent && setFailed(true),
    );

    return () => {
      isCurrent = false;
    };
  }, [workspace.id, project.id, attempt]);

  const noteForm = workspace.membership?.role !== "VIEWER" && (
    <ProjectNoteForm workspace={workspace} project={project} onLeft={setStanding} />
  );

  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="flex min-h-14 shrink-0 items-center gap-6 border-b border-line px-4 pt-2 md:px-6 md:pt-3">
        <h1 className="hidden min-w-0 truncate font-display text-xl md:block">{project.name}</h1>
        <ProjectTabs workspaceId={workspace.id} projectId={project.id} view={null} />
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6 md:px-6 md:py-8">
        <div className="max-w-[760px]">
          {failed ? (
            <div role="alert">
              <p className="mb-4 text-ink-secondary">The status could not be loaded.</p>
              <button
                type="button"
                onClick={() => setAttempt((current) => current + 1)}
                className={BUTTON_SECONDARY}
              >
                Try again
              </button>
            </div>
          ) : !standing ? (
            <p role="status" className="text-ink-muted">
              Loading the status…
            </p>
          ) : standing.counts.total === 0 && standing.ideaCount === 0 && !standing.note ? (
            <div className="max-w-[60ch]">
              <h2 className="font-display text-2xl">Nothing to pick up yet</h2>
              <p className="mt-3 text-ink-secondary">
                Once there is work on the board, this page says where it stopped and what comes
                next.
              </p>
              <div className="mt-6">{noteForm}</div>
            </div>
          ) : (
            <Answer standing={standing} workspaceId={workspace.id} projectId={project.id}>
              {noteForm}
            </Answer>
          )}
        </div>
      </div>
    </main>
  );
};

interface Place {
  workspaceId: string;
  projectId: string;
}

const Answer: React.FC<
  { standing: Standing; children: React.ReactNode } & Place
> = ({ standing, children, ...place }) => {
  const { note, counts, doing, next, ideas, ideaCount, recent, decisions } = standing;
  const { traced, silent } = splitByTrace(doing);
  const [stopped, ...others] = traced;

  return (
    <div className="space-y-10">
      <section>
        <p className="text-[13px] text-ink-muted">
          {counts.total === 0
            ? "No items yet."
            : `${counts.done} of ${counts.total} done, ${counts.doing} in progress, ${counts.waiting} not started.`}{" "}
          Last activity {daysAgo(standing.lastActivityAt)}.
        </p>
        {note && (
          <div className="mt-4">
            <h2 className="font-display text-2xl">Where it was left</h2>
            <p className="mt-3 whitespace-pre-wrap border-l-4 border-accent pl-4 [overflow-wrap:anywhere] md:pl-5">
              {note.text}
            </p>
            <p className="mt-2 pl-5 text-[13px] text-ink-muted md:pl-6">
              {signature(note)}, {formatWhen(note.at)} ({daysAgo(note.at)}).
              {note.isOutdated && " Work went on after this note."}
            </p>
          </div>
        )}
        <div className="mt-5">{children}</div>
      </section>

      {(stopped || !note) && (
        <section>
          <h2 className={`font-display ${note ? "text-base" : "text-2xl"}`}>
            {!stopped
              ? "Nothing shows where the work stopped"
              : note
                ? "Worked on last"
                : "The work stopped here"}
          </h2>
          {stopped ? (
            <div
              className={`mt-4 border-l-4 pl-4 md:pl-5 ${note ? "border-line-strong" : "border-accent"}`}
            >
              <ItemHeading item={stopped} {...place} isLarge />
              <Trace item={stopped} />
            </div>
          ) : (
            <p className="mt-2 max-w-[60ch] text-ink-secondary">
              {counts.doing === 0
                ? "No item is in progress."
                : "Nobody left a note or a commit on what is in progress."}{" "}
              A comment such as “Works on Chrome. Next: fix Safari” on an item in progress shows up
              here.
            </p>
          )}
        </section>
      )}

      {others.length > 0 && (
        <Part title="Also in progress">
          {others.map((item) => (
            <li key={item.id} className="py-4">
              <ItemHeading item={item} {...place} />
              <Trace item={item} />
            </li>
          ))}
        </Part>
      )}

      {silent.length > 0 && (
        <Part
          title="In progress, but nothing recorded"
          hint="No note, no commit. Were these really started?"
        >
          {silent.map((item) => (
            <li key={item.id} className="py-3">
              <ItemHeading item={item} {...place} />
              {item.since && (
                <p className="mt-0.5 text-[13px] text-ink-muted">
                  {item.state} since {formatWhen(item.since)} ({daysAgo(item.since)})
                </p>
              )}
            </li>
          ))}
        </Part>
      )}

      {next.length > 0 && (
        <Part title="Next, most urgent first">
          {next.map((item) => (
            <li key={item.id} className="py-3">
              <ItemHeading item={item} {...place} />
            </li>
          ))}
        </Part>
      )}
      {counts.waiting > next.length && (
        <p className="!mt-3 text-[13px] text-ink-muted">
          The first {next.length} of {counts.waiting} are listed.
        </p>
      )}

      {ideas.length > 0 && (
        <Part title="Ideas" hint="Nobody decided to do these yet, so they are not counted.">
          {ideas.map((idea) => (
            <li key={idea.id} className="py-3">
              <RouteLink
                to={{ kind: "work-item", ...place, itemId: idea.id }}
                className="font-medium [overflow-wrap:anywhere] hover:underline"
              >
                {idea.title}
              </RouteLink>
              {idea.description && (
                <p className="mt-0.5 line-clamp-2 text-[13px] text-ink-secondary [overflow-wrap:anywhere]">
                  {idea.description}
                </p>
              )}
              <p className="mt-0.5 text-[13px] text-ink-muted">
                {idea.key}, since {daysAgo(idea.since)}
              </p>
            </li>
          ))}
        </Part>
      )}
      {ideaCount > ideas.length && (
        <p className="!mt-3 text-[13px] text-ink-muted">
          The newest {ideas.length} of {ideaCount} are listed.
        </p>
      )}

      {recent.length > 0 && (
        <Part
          title="What happened last"
          hint="Commits show up when their message names an item, such as “fix the coupon (CR-42)”."
        >
          {recent.map((entry, index) => (
            <Recent key={`${entry.at} ${index}`} entry={entry} {...place} />
          ))}
        </Part>
      )}

      {decisions.length > 0 && (
        <Part title="Decisions">
          {decisions.map((decision) => {
            const label = decisionLabel(decision.status);
            return (
              <li key={decision.id} className="py-3">
                <RouteLink
                  to={{
                    kind: "decision",
                    workspaceId: place.workspaceId,
                    decisionId: decision.id,
                  }}
                  className="font-medium [overflow-wrap:anywhere] hover:underline"
                >
                  {decision.title}
                </RouteLink>
                <p className="mt-0.5 line-clamp-3 text-[13px] text-ink-secondary [overflow-wrap:anywhere]">
                  <span className="text-ink-muted">{label.text}.</span> {decision.decision}
                </p>
              </li>
            );
          })}
        </Part>
      )}
    </div>
  );
};

const Part: React.FC<{ title: string; hint?: string; children: React.ReactNode }> = ({
  title,
  hint,
  children,
}) => (
  <section>
    <h2 className="font-display text-base">{title}</h2>
    {hint && <p className="mt-0.5 text-[13px] text-ink-muted">{hint}</p>}
    <ul className="mt-2 divide-y divide-line border-y border-line">{children}</ul>
  </section>
);

const ItemHeading: React.FC<{ item: StandingItem; isLarge?: boolean } & Place> = ({
  item,
  isLarge = false,
  ...place
}) => (
  <>
    <RouteLink
      to={{ kind: "work-item", ...place, itemId: item.id }}
      className={`block w-fit max-w-full [overflow-wrap:anywhere] hover:underline ${
        isLarge ? "font-display text-lg leading-snug" : "font-medium"
      }`}
    >
      {item.title}
    </RouteLink>
    <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-muted">
      <TypeMark type={item.type} />
      <ItemKey itemKey={item.key} />
      <PriorityMark priority={item.priority} />
      <span>{item.assignee ?? "Nobody"}</span>
      {item.partOf && <span className="min-w-0 truncate">Part of {item.partOf}</span>}
    </div>
  </>
);

/** What was left behind on an item: the last note, the last commit, or an edit. */
const Trace: React.FC<{ item: OpenWork }> = ({ item: { lastNote, lastCommit, editedAt } }) => (
  <div className="mt-3 space-y-3">
    {lastNote && (
      <div>
        <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{lastNote.text}</p>
        <p className="mt-1 text-[13px] text-ink-muted">
          {lastNote.by ?? "Someone"}, {formatWhen(lastNote.at)} ({daysAgo(lastNote.at)})
        </p>
      </div>
    )}
    {lastCommit && <Commit commit={lastCommit} />}
    {!lastNote && !lastCommit && editedAt && (
      <p className="text-[13px] text-ink-muted">
        No note and no commit. Its details were last edited {daysAgo(editedAt)}.
      </p>
    )}
  </div>
);

const Commit: React.FC<{ commit: StandingCommit }> = ({ commit }) => {
  const href = commitHref(commit.url);
  const sha = commit.sha.slice(0, 7);

  return (
    <div>
      <p className="[overflow-wrap:anywhere]">{commitTitle(commit.message)}</p>
      <p className="mt-0.5 text-[13px] text-ink-muted">
        Commit{" "}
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
        by {commit.by}, {formatWhen(commit.at)} ({daysAgo(commit.at)})
      </p>
    </div>
  );
};

const Recent: React.FC<{ entry: RecentEntry } & Place> = ({ entry, ...place }) => (
  <li className="grid gap-x-6 gap-y-1 py-3 sm:grid-cols-[112px_minmax(0,1fr)]">
    <p className="text-[13px] text-ink-muted" title={formatWhen(entry.at)}>
      {daysAgo(entry.at)}
    </p>
    <div className="min-w-0">
      {entry.kind === "project-note" && (
        <>
          <p className="text-[13px] text-ink-muted">
            Earlier note on the project by {signature(entry.note)}
          </p>
          <p className="mt-0.5 whitespace-pre-wrap [overflow-wrap:anywhere]">{entry.note.text}</p>
        </>
      )}
      {entry.items.map((item) => (
        <p key={item.id} className="text-[13px] text-ink-muted [overflow-wrap:anywhere]">
          {entry.kind === "finished" && "Finished "}
          <RouteLink
            to={{ kind: "work-item", ...place, itemId: item.id }}
            className="text-ink-secondary hover:text-ink hover:underline"
          >
            {item.key} {item.title}
          </RouteLink>
        </p>
      ))}
      {entry.kind === "note" && (
        <p className="mt-0.5 line-clamp-3 whitespace-pre-wrap [overflow-wrap:anywhere]">
          <span className="text-ink-muted">{entry.note.by ?? "Someone"}:</span> {entry.note.text}
        </p>
      )}
      {entry.kind === "commit" && <Commit commit={entry.commit} />}
    </div>
  </li>
);
