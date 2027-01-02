import React, { useEffect, useState } from "react";

import { api } from "../api/api";
import { ListSection } from "../components/ui/ListSection";
import { TooLong } from "../components/ui/TooLong";
import { ItemKey, TypeMark } from "../components/ui/WorkItemMarks";
import { ALERT } from "../components/ui/controls";
import { RouteLink } from "../context/NavigateContext";
import { formatWhen } from "../services/activity-labels";
import { commentAnchor } from "../services/comments";
import {
  SEARCH_FIELD_ID,
  SEARCH_TEXT_MAX,
  SEARCH_TEXT_MIN,
  markWords,
} from "../services/search";
import { signature } from "../services/standing";
import { commitHref, decisionLabel } from "../services/thread-labels";
import type { SearchItemRef, SearchResult } from "../types/api.types";

const PAUSE_MS = 300;
const LINK = "font-medium [overflow-wrap:anywhere] hover:underline";
const DETAILS = "mt-1 text-[13px] text-ink-muted [overflow-wrap:anywhere]";

/** The address first, for a reload and a shared link; then what another screen sent along. */
function initialText(): string {
  const sent = (window.history.state as { text?: unknown } | null)?.text;
  return (
    new URLSearchParams(window.location.search).get("q") ?? (typeof sent === "string" ? sent : "")
  );
}

/** Looks through everything that was written in the workspace. */
export const Search: React.FC<{ workspaceId: string }> = ({ workspaceId }) => {
  const [text, setText] = useState(initialText);
  const [answer, setAnswer] = useState<{ for: string; result: SearchResult } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const wanted = text.trim();
  const isSearchable = wanted.length >= SEARCH_TEXT_MIN && wanted.length <= SEARCH_TEXT_MAX;

  useEffect(() => {
    let isCurrent = true;
    // Once per pause, not per letter: the server answers so many requests a minute.
    const timer = setTimeout(() => {
      try {
        const query = wanted ? `?${new URLSearchParams({ q: wanted }).toString()}` : "";
        window.history.replaceState(null, "", window.location.pathname + query);
      } catch {
        // Browsers refuse too many changes in a row. The next one brings it up to date.
      }
      setError(null);
      if (!isSearchable) {
        setAnswer(null);
        return;
      }
      api.search(workspaceId, wanted).then(
        (result) => isCurrent && setAnswer({ for: wanted, result }),
        (err: unknown) =>
          isCurrent && setError(err instanceof Error ? err.message : "The search did not work."),
      );
    }, PAUSE_MS);

    return () => {
      isCurrent = false;
      clearTimeout(timer);
    };
  }, [workspaceId, wanted, isSearchable]);

  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="hidden min-h-14 shrink-0 items-center border-b border-line px-6 pt-3 md:flex">
        <h1 className="font-display text-xl">Search</h1>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6 md:px-6 md:py-8">
        <div className="max-w-[760px]">
          <label htmlFor={SEARCH_FIELD_ID} className="sr-only">
            Search the workspace
          </label>
          <input
            id={SEARCH_FIELD_ID}
            type="search"
            autoFocus
            autoComplete="off"
            value={text}
            placeholder="A word, an item key or a commit"
            onChange={(event) => setText(event.target.value)}
            className="field"
          />
          <TooLong text={wanted} limit={SEARCH_TEXT_MAX} />

          {error && (
            <p role="alert" className={`${ALERT} mt-4`}>
              {error}
            </p>
          )}
          <Summary answer={answer} isSearching={isSearchable && answer?.for !== wanted && !error} />
          {answer && <Results workspaceId={workspaceId} {...answer} />}
        </div>
      </div>
    </main>
  );
};

const Summary: React.FC<{
  answer: { for: string; result: SearchResult } | null;
  isSearching: boolean;
}> = ({ answer, isSearching }) => {
  let words = "Looks through items, comments, notes, commits and decisions of every project.";
  if (answer) {
    const { items, comments, notes, commits, decisions, more } = answer.result;
    const count = [items, comments, notes, commits, decisions].reduce(
      (sum, { length }) => sum + length,
      0,
    );
    words =
      count === 0
        ? `Nothing has “${answer.for}” in it. Fewer or shorter words find more.`
        : `${count}${more.length > 0 ? " or more" : ""} found for “${answer.for}”.`;
  } else if (isSearching) {
    words = "Searching…";
  }
  return (
    <p role="status" className="mt-3 text-[13px] text-ink-muted [overflow-wrap:anywhere]">
      {words}
    </p>
  );
};

const Results: React.FC<{ workspaceId: string; for: string; result: SearchResult }> = ({
  workspaceId,
  for: searched,
  result: { items, comments, notes, commits, decisions, more },
}) => {
  const marked = (text: string): React.ReactNode => <Marked text={text} search={searched} />;
  const hintFor = (kind: SearchResult["more"][number], count: number): { hint?: string } =>
    more.includes(kind) ? { hint: `The first ${count}. Another word narrows it down.` } : {};
  const toItem = (item: SearchItemRef) =>
    ({
      kind: "work-item",
      workspaceId,
      projectId: item.project.id,
      itemId: item.id,
    }) as const;

  return (
    <div className="mt-8 space-y-10">
      {items.length > 0 && (
        <ListSection title="Items" {...hintFor("items", items.length)}>
          {items.map((item) => (
            <li key={item.id} className="py-3">
              <RouteLink to={toItem(item)} className={LINK}>
                {marked(item.title)}
              </RouteLink>
              {item.excerpt && (
                <p className="mt-0.5 text-ink-secondary [overflow-wrap:anywhere]">
                  {marked(item.excerpt)}
                </p>
              )}
              <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-muted">
                <span className="text-ink-secondary">{item.project.name}</span>
                <TypeMark type={item.type} />
                <ItemKey itemKey={item.key} />
                <span>{item.isIdea ? "Idea" : item.state}</span>
              </div>
            </li>
          ))}
        </ListSection>
      )}

      {comments.length > 0 && (
        <ListSection title="Comments" {...hintFor("comments", comments.length)}>
          {comments.map(({ id, excerpt, at, item, ...author }) => (
            <li key={id} className="py-3">
              <p className="[overflow-wrap:anywhere]">{marked(excerpt)}</p>
              <p className={DETAILS}>
                {signature(author)} on{" "}
                <RouteLink
                  to={toItem(item)}
                  suffix={commentAnchor(id)}
                  className="text-ink-secondary hover:text-ink hover:underline"
                >
                  {item.key} {item.title}
                </RouteLink>
                , {formatWhen(at)}
              </p>
            </li>
          ))}
        </ListSection>
      )}

      {notes.length > 0 && (
        <ListSection title="Where projects were left" {...hintFor("notes", notes.length)}>
          {notes.map(({ id, excerpt, at, project, ...author }) => (
            <li key={id} className="py-3">
              <p className="[overflow-wrap:anywhere]">{marked(excerpt)}</p>
              <p className={DETAILS}>
                {signature(author)} on{" "}
                <RouteLink
                  to={{ kind: "project-standing", workspaceId, projectId: project.id }}
                  className="text-ink-secondary hover:text-ink hover:underline"
                >
                  {project.name}
                </RouteLink>
                , {formatWhen(at)}
              </p>
            </li>
          ))}
        </ListSection>
      )}

      {commits.length > 0 && (
        <ListSection title="Commits" {...hintFor("commits", commits.length)}>
          {commits.map(({ id, sha, excerpt, by, at, url, items: named }) => {
            const href = commitHref(url);
            const short = sha.slice(0, 7);
            return (
              <li key={id} className="py-3">
                <p className="[overflow-wrap:anywhere]">{marked(excerpt)}</p>
                <p className={DETAILS}>
                  {href ? (
                    <a
                      href={href}
                      target="_blank"
                      rel="noreferrer"
                      className="font-mono underline underline-offset-2 hover:text-ink"
                    >
                      {short}
                    </a>
                  ) : (
                    <span className="font-mono">{short}</span>
                  )}{" "}
                  by {by}, {formatWhen(at)}
                  {named.map((item) => (
                    <React.Fragment key={item.id}>
                      {", "}
                      <RouteLink
                        to={toItem(item)}
                        className="text-ink-secondary hover:text-ink hover:underline"
                      >
                        {item.key} {item.title}
                      </RouteLink>
                    </React.Fragment>
                  ))}
                </p>
              </li>
            );
          })}
        </ListSection>
      )}

      {decisions.length > 0 && (
        <ListSection title="Decisions" {...hintFor("decisions", decisions.length)}>
          {decisions.map(({ id, title, status, excerpt }) => (
            <li key={id} className="py-3">
              <RouteLink to={{ kind: "decision", workspaceId, decisionId: id }} className={LINK}>
                {marked(title)}
              </RouteLink>
              <p className="mt-0.5 text-ink-secondary [overflow-wrap:anywhere]">
                <span className="text-ink-muted">{decisionLabel(status).text}.</span> {marked(excerpt)}
              </p>
            </li>
          ))}
        </ListSection>
      )}
    </div>
  );
};

const Marked: React.FC<{ text: string; search: string }> = ({ text, search }) => (
  <>
    {markWords(text, search).map((piece, index) =>
      piece.isMatch ? (
        <mark key={index} className="rounded-sm bg-accent/25 text-inherit">
          {piece.text}
        </mark>
      ) : (
        piece.text
      ),
    )}
  </>
);
