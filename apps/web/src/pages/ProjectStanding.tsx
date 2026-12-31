import React, { useEffect, useRef, useState } from "react";

import { api } from "../api/api";
import { AboutProject } from "../components/work-stream/AboutProject";
import { FinishedList } from "../components/work-stream/FinishedList";
import { FillFromRepository } from "../components/work-stream/FillFromRepository";
import { ProjectNoteForm } from "../components/work-stream/ProjectNoteForm";
import { ProjectReleases } from "../components/work-stream/ProjectReleases";
import { ProjectTabs } from "../components/work-stream/ProjectTabs";
import { FormattedText } from "../components/ui/FormattedText";
import { LinkedText } from "../components/ui/LinkedText";
import { ListSection } from "../components/ui/ListSection";
import { BlockedMark, DueMark, ItemKey, NextMark, PriorityMark, TypeMark } from "../components/ui/WorkItemMarks";
import { BUTTON_SECONDARY } from "../components/ui/controls";
import { RouteLink } from "../context/NavigateContext";
import { useCreatedItems } from "../context/NewItemContext";
import { useReturns } from "../hooks/useReturns";
import { useTitle } from "../hooks/useTitle";
import { describeChangeOf, formatWhen } from "../services/activity-labels";
import { countNew, daysAgo, signature, splitByTrace } from "../services/standing";
import { commitHref, commitTitle, decisionLabel } from "../services/thread-labels";
import { recordVisit } from "../services/visits";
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
  /** When this person was here before, or null when this is the first time. */
  const [lastVisit, setLastVisit] = useState<string | null>(null);
  const userId = workspace.membership?.userId;
  const returns = useReturns();
  const isShown = useRef(false);
  useTitle(`${project.name}: Status`);
  useCreatedItems(({ projectId }) => {
    if (projectId === project.id) setAttempt((current) => current + 1);
    return false;
  });

  useEffect(() => {
    let isCurrent = true;
    setFailed(false);

    api.getProjectStanding(workspace.id, project.id).then(
      (loaded) => {
        if (!isCurrent) return;
        // Only now: a page that did not load was not seen.
        setLastVisit(recordVisit(`devforge_status_visit_${userId}_${project.id}`));
        setStanding(loaded);
        isShown.current = true;
      },
      () => isCurrent && !isShown.current && setFailed(true),
    );

    return () => {
      isCurrent = false;
    };
  }, [workspace.id, project.id, userId, attempt, returns]);

  const canEdit = workspace.membership?.role !== "VIEWER";
  const noteForm = canEdit && (
    <ProjectNoteForm workspace={workspace} project={project} onLeft={setStanding} />
  );

  const about = standing?.about && (canEdit || standing.about.text) && (
    <AboutProject
      workspace={workspace}
      projectId={project.id}
      about={standing.about}
      onStored={(stored) => setStanding((current) => current && { ...current, about: stored })}
    />
  );

  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="flex min-h-14 shrink-0 items-center gap-6 border-b border-line px-4 pt-2 md:px-6 md:pt-3">
        <h1 className="hidden min-w-0 truncate font-display text-xl md:block">{project.name}</h1>
        <ProjectTabs workspaceId={workspace.id} projectId={project.id} view={null} />
      </header>

      {/* "relative" keeps text for screen readers in here; it would make the page itself longer. */}
      <div className="relative min-h-0 flex-1 overflow-y-auto px-4 py-6 md:px-6 md:py-8">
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
          ) : standing.counts.total === 0 && standing.ideaCount === 0 &&
            !standing.note &&
            standing.looseCommits.count === 0 ? (
            <div className="max-w-[60ch]">
              <h2 className="font-display text-2xl">Nothing to pick up yet</h2>
              <p className="mt-3 text-ink-secondary">
                Once there is work on the board, this page says where it stopped and what comes
                next.
              </p>
              <div className="mt-6">{noteForm}</div>
              {about && <div className="mt-8">{about}</div>}
              {noteForm && (
                <FillFromRepository workspaceId={workspace.id} projectName={project.name} />
              )}
            </div>
          ) : (
            <Answer
              standing={standing}
              projectName={project.name}
              canEdit={canEdit}
              about={about}
              lastVisit={lastVisit}
              workspaceId={workspace.id}
              projectId={project.id}
            >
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
  {
    standing: Standing;
    projectName: string;
    canEdit: boolean;
    about: React.ReactNode;
    lastVisit: string | null;
    children: React.ReactNode;
  } & Place
> = ({ standing, projectName, canEdit, about, lastVisit, children, ...place }) => {
  const { note, counts, doing, next, looseCommits, finished, ideas, ideaCount, recent, decisions } = standing;
  const { traced, silent } = splitByTrace(doing);
  const newCount = lastVisit ? countNew(recent, lastVisit) : 0;
  const [stopped, ...others] = traced;

  return (
    <div className="space-y-10">
      <section>
        <p className="text-[13px] text-ink-muted">
          {counts.total === 0
            ? "No items yet."
            : `${counts.done} of ${counts.total} done, ${counts.doing} in progress, ${counts.waiting} not started.`}{" "}
          Last activity {daysAgo(standing.lastActivityAt)}.
          {newCount > 0 && (
            <>
              {" "}
              <button
                type="button"
                onClick={() => document.getElementById(CHANGES_ID)?.scrollIntoView()}
                className="rounded text-ink-secondary underline underline-offset-2 hover:text-ink"
              >
                See what is new since you were here
              </button>
            </>
          )}
        </p>
        {note && (
          <div className="mt-4">
            <h2 className="font-display text-2xl">Where it was left</h2>
            <FormattedText
              text={note.text}
              className="mt-3 border-l-4 border-accent pl-4 md:pl-5"
            />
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
              <ItemHeading item={stopped} {...place} isLarge isBegun />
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
        <ListSection title="Also in progress">
          {others.map((item) => (
            <li key={item.id} className="py-4">
              <ItemHeading item={item} {...place} isBegun />
              <Trace item={item} />
            </li>
          ))}
        </ListSection>
      )}

      {silent.length > 0 && (
        <ListSection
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
        </ListSection>
      )}

      {about}

      {looseCommits.count > 0 && (
        <ListSection
          title="Commits without an item"
          hint={`${note ? "From after the note above. " : ""}To link one, put an item's key in its message, such as “fix the coupon (CR-42)”.`}
        >
          {looseCommits.commits.map((commit) => (
            <li key={commit.sha} className="py-3">
              <Commit commit={commit} />
            </li>
          ))}
        </ListSection>
      )}
      {looseCommits.count > looseCommits.commits.length && (
        <p className="!mt-3 text-[13px] text-ink-muted">
          The newest {looseCommits.commits.length} of {looseCommits.count} are listed.
        </p>
      )}
      {looseCommits.mayMiss && (
        <p className="text-[13px] text-ink-muted">
          Commits that name no item can show up here too. For that, an admin chooses this project
          for its repository on the{" "}
          <RouteLink
            to={{ kind: "github", workspaceId: place.workspaceId }}
            className="text-ink-secondary underline underline-offset-2 hover:text-ink"
          >
            GitHub page
          </RouteLink>
          .
        </p>
      )}

      {next.length > 0 && (
        <ListSection
          title={next[0]!.isNext ? "Next" : "Next, most urgent first"}
          hint={
            next[0]!.isNext
              ? "What was chosen to be done next, then the most urgent."
              : canEdit && "To put one on top, choose “Do next” in its menu."
          }
        >
          {next.map((item) => (
            <li key={item.id} className="py-3">
              <ItemHeading item={item} {...place} />
            </li>
          ))}
        </ListSection>
      )}
      {counts.waiting > next.length && (
        <p className="!mt-3 text-[13px] text-ink-muted">
          The first {next.length} of {counts.waiting} are listed.
        </p>
      )}

      {(finished.length > 0 || standing.writtenDownDone > 0) && (
        <FinishedList
          finished={finished}
          writtenDownDone={standing.writtenDownDone}
          projectName={projectName}
          {...place}
        />
      )}

      <ProjectReleases
        standing={standing}
        projectName={projectName}
        canEdit={canEdit}
        {...place}
      />

      {ideas.length > 0 && (
        <ListSection title="Ideas" hint="Nobody decided to do these yet, so they are not counted.">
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
        </ListSection>
      )}
      {ideaCount > ideas.length && (
        <p className="!mt-3 text-[13px] text-ink-muted">
          The newest {ideas.length} of {ideaCount} are listed.
        </p>
      )}

      {recent.length > 0 && (
        <Changes
          recent={recent}
          hasMoreRecent={standing.hasMoreRecent ?? false}
          lastVisit={lastVisit}
          {...place}
        />
      )}

      {decisions.length > 0 && (
        <ListSection title="Decisions">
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
        </ListSection>
      )}
    </div>
  );
};

const ItemHeading: React.FC<
  {
    item: StandingItem;
    isLarge?: boolean;
    /** Says how far it is, unless that is just In Progress, as the lists here are called. */
    isBegun?: boolean;
  } & Place
> = ({
  item,
  isLarge = false,
  isBegun = false,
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
      {isBegun && item.state !== "In Progress" && (
        <span className="font-semibold text-ink-secondary">{item.state}</span>
      )}
      <TypeMark type={item.type} />
      <ItemKey itemKey={item.key} />
      <NextMark isNext={item.isNext} />
      <PriorityMark priority={item.priority} />
      <DueMark dueDate={item.dueDate} />
      <BlockedMark by={item.blockedBy} />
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
        <FormattedText text={lastNote.text} />
        <p className="mt-1 text-[13px] text-ink-muted">
          {signature(lastNote)}, {formatWhen(lastNote.at)} ({daysAgo(lastNote.at)})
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
      <p className="[overflow-wrap:anywhere]">
        <LinkedText text={commitTitle(commit.message)} />
      </p>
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

const CHANGES_ID = "what-happened";
const LONGER_LIST = 200;

/** Everything that happened, with a line where this person was here before. */
const Changes: React.FC<
  { recent: RecentEntry[]; hasMoreRecent: boolean; lastVisit: string | null } & Place
> = ({ recent, hasMoreRecent, lastVisit, ...place }) => {
  /** Asked for later. Forgotten when the page itself loads something newer. */
  const [longer, setLonger] = useState<{
    after: RecentEntry[];
    entries: RecentEntry[];
    hasMore: boolean;
  } | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  const isLonger = longer?.after === recent;
  const entries = isLonger ? longer.entries : recent;
  const hasMore = isLonger ? longer.hasMore : hasMoreRecent;
  const newCount = lastVisit ? countNew(entries, lastVisit) : 0;

  const showMore = async (): Promise<void> => {
    setIsLoading(true);
    setFailed(false);
    try {
      const found = await api.getProjectChanges(place.workspaceId, place.projectId, LONGER_LIST);
      setLonger({ after: recent, ...found });
    } catch {
      setFailed(true);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div id={CHANGES_ID} className="scroll-mt-4">
      <ListSection
        title="What happened last"
        hint={
          lastVisit
            ? newCount === 0
              ? `Nothing new since you were here ${daysAgo(lastVisit)}.`
              : `${newCount}${hasMore && newCount === entries.length ? " or more" : ""} new since you were here ${daysAgo(lastVisit)}.`
            : "Commits show up when their message names an item, such as “fix the coupon (CR-42)”."
        }
      >
        {entries.map((entry, index) => (
          <React.Fragment key={`${entry.at} ${index}`}>
            {lastVisit && newCount > 0 && index === newCount && (
              <li className="py-2 text-[13px] text-accent">
                You were here on {formatWhen(lastVisit)}. What follows is older.
              </li>
            )}
            <Recent entry={entry} {...place} />
          </React.Fragment>
        ))}
      </ListSection>
      {hasMore && !isLonger && (
        <button
          type="button"
          onClick={() => void showMore()}
          disabled={isLoading}
          className={`${BUTTON_SECONDARY} mt-4`}
        >
          {isLoading ? "Loading…" : "Show more"}
        </button>
      )}
      {hasMore && isLonger && (
        <p className="mt-3 text-[13px] text-ink-muted">
          The newest {entries.length} are listed. Each item shows its whole history.
        </p>
      )}
      {failed && (
        <p role="alert" className="mt-3 text-[13px] text-ink-secondary">
          The older ones could not be loaded. Try again.
        </p>
      )}
    </div>
  );
};

/** Of many items created in one go, the first few are named. */
const NAMED_ITEMS = 5;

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
          <FormattedText text={entry.note.text} className="mt-0.5" />
        </>
      )}
      {entry.items.slice(0, NAMED_ITEMS).map((item) => (
        <p key={item.id} className="text-[13px] text-ink-muted [overflow-wrap:anywhere]">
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
          <span className="text-ink-muted">{signature(entry.note)}:</span>{" "}
          <LinkedText text={entry.note.text} />
        </p>
      )}
      {entry.items.length > NAMED_ITEMS && (
        <p className="text-[13px] text-ink-muted">and {entry.items.length - NAMED_ITEMS} more</p>
      )}
      {entry.kind === "commit" && <Commit commit={entry.commit} />}
      {entry.kind === "change" && (
        <p className="mt-0.5 [overflow-wrap:anywhere]">
          {describeChangeOf(entry.change, entry.items.length)}
        </p>
      )}
      {entry.kind === "decision" && (
        <>
          <RouteLink
            to={{
              kind: "decision",
              workspaceId: place.workspaceId,
              decisionId: entry.decision.id,
            }}
            className="text-[13px] text-ink-secondary [overflow-wrap:anywhere] hover:text-ink hover:underline"
          >
            {entry.decision.title}
          </RouteLink>
          <p className="mt-0.5">Decision: {decisionLabel(entry.decision.status).text}</p>
        </>
      )}
    </div>
  </li>
);
