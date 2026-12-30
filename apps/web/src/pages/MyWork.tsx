import React, { useEffect, useState } from "react";

import { api } from "../api/api";
import { ListSection } from "../components/ui/ListSection";
import { BlockedMark, DueMark, ItemKey, PriorityMark, TypeMark } from "../components/ui/WorkItemMarks";
import { BUTTON_SECONDARY } from "../components/ui/controls";
import { RouteLink } from "../context/NavigateContext";
import type { MyWork as Work, MyWorkItem } from "../types/api.types";

/** What the signed-in person still has to do, in every project of the workspace. */
export const MyWork: React.FC<{ workspaceId: string }> = ({ workspaceId }) => {
  const [work, setWork] = useState<Work | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let isCurrent = true;
    setFailed(false);

    api.getMyWork(workspaceId).then(
      (loaded) => isCurrent && setWork(loaded),
      () => isCurrent && setFailed(true),
    );

    return () => {
      isCurrent = false;
    };
  }, [workspaceId, attempt]);

  const list = (title: string, items: MyWorkItem[]): React.ReactNode =>
    items.length > 0 && (
      <ListSection title={`${title} (${items.length})`}>
        {items.map((item) => (
          <li key={item.id} className="py-3">
            <RouteLink
              to={{ kind: "work-item", workspaceId, projectId: item.project.id, itemId: item.id }}
              className="block w-fit max-w-full font-medium [overflow-wrap:anywhere] hover:underline"
            >
              {item.title}
            </RouteLink>
            <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-muted">
              <span className="min-w-0 truncate text-ink-secondary">{item.project.name}</span>
              <TypeMark type={item.type} />
              <ItemKey itemKey={item.key} />
              <PriorityMark priority={item.priority} />
              <DueMark dueDate={item.dueDate} />
              <BlockedMark by={item.blockedBy} />
              <span>{item.state}</span>
            </div>
          </li>
        ))}
      </ListSection>
    );

  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="hidden min-h-14 shrink-0 items-center border-b border-line px-6 pt-3 md:flex">
        <h1 className="font-display text-xl">My work</h1>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6 md:px-6 md:py-8">
        <div className="max-w-[760px]">
          {failed ? (
            <div role="alert">
              <p className="mb-4 text-ink-secondary">Your work could not be loaded.</p>
              <button
                type="button"
                onClick={() => setAttempt((current) => current + 1)}
                className={BUTTON_SECONDARY}
              >
                Try again
              </button>
            </div>
          ) : !work ? (
            <p role="status" className="text-ink-muted">
              Loading your work…
            </p>
          ) : work.doing.length + work.waiting.length === 0 ? (
            <div className="max-w-[60ch]">
              <h2 className="font-display text-2xl">Nothing is waiting for you</h2>
              <p className="mt-3 text-ink-secondary">
                Unfinished items appear here, from every project, when you are their assignee.
              </p>
            </div>
          ) : (
            <div className="space-y-10">
              {list("In progress", work.doing)}
              {list("Not started", work.waiting)}
            </div>
          )}
        </div>
      </div>
    </main>
  );
};
