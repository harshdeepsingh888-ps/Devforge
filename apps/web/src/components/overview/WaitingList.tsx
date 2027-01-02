import React from "react";

import { RouteLink } from "../../context/NavigateContext";
import { useWaiting } from "../../context/WaitingContext";
import { commentAnchor } from "../../services/comments";
import { withoutMarks } from "../../services/formatted-text";
import { daysAgo, signature } from "../../services/standing";
import type { WaitingItem } from "../../types/api.types";
import { DueMark, ItemKey } from "../ui/WorkItemMarks";

const LINK = "font-medium [overflow-wrap:anywhere] hover:underline";

/** What stands still until the reader does something. Nothing at all when nothing does. */
export const WaitingList: React.FC<{ workspaceId: string }> = ({ workspaceId }) => {
  const { waiting, hasFailed, count } = useWaiting();

  if (hasFailed) {
    return <p className="mb-8 text-[13px] text-ink-muted">What waits for you could not be loaded.</p>;
  }
  if (!waiting || count === 0) return null;

  const itemRow = (what: string, item: WaitingItem): React.ReactNode => (
    <Row key={item.id} what={what}>
      <RouteLink
        to={{ kind: "work-item", workspaceId, projectId: item.project.id, itemId: item.id }}
        className={LINK}
      >
        {item.title}
      </RouteLink>
      <Marks>
        <span className="min-w-0 truncate text-ink-secondary">{item.project.name}</span>
        <ItemKey itemKey={item.key} />
        <DueMark dueDate={item.dueDate} />
        {item.assignee && <span>{item.assignee}</span>}
      </Marks>
    </Row>
  );

  return (
    <section className="mb-10" aria-labelledby="waiting-heading">
      <h2 id="waiting-heading" className="font-display text-base">
        Waiting for you ({count})
      </h2>
      <ul className="mt-2 divide-y divide-line border-y border-line">
        {waiting.questions.map(({ id, text, item, at, ...author }) => (
          <Row key={id} what="Answer">
            <RouteLink
              to={{ kind: "work-item", workspaceId, projectId: item.project.id, itemId: item.id }}
              suffix={commentAnchor(id)}
              className={LINK}
            >
              {item.title}
            </RouteLink>
            <p className="mt-0.5 line-clamp-2 whitespace-pre-line text-ink-secondary [overflow-wrap:anywhere]">
              {withoutMarks(text)}
            </p>
            <Marks>
              <span className="min-w-0 truncate text-ink-secondary">{item.project.name}</span>
              <ItemKey itemKey={item.key} />
              <span>
                {signature(author)}, {daysAgo(at)}
              </span>
            </Marks>
          </Row>
        ))}
        {waiting.dated.map((item) => itemRow("Do", item))}
        {waiting.reviews.map((item) => itemRow("Review", item))}
        {waiting.decisions.map(({ id, title, project }) => (
          <Row key={id} what="Decide">
            <RouteLink to={{ kind: "decision", workspaceId, decisionId: id }} className={LINK}>
              {title}
            </RouteLink>
            <Marks>
              <span className="min-w-0 truncate text-ink-secondary">
                {project?.name ?? "The whole workspace"}
              </span>
            </Marks>
          </Row>
        ))}
      </ul>
    </section>
  );
};

const Row: React.FC<{ what: string; children: React.ReactNode }> = ({ what, children }) => (
  <li className="flex gap-4 py-3">
    <span className="w-14 shrink-0 text-[13px] leading-6 text-ink-muted">{what}</span>
    <div className="min-w-0">{children}</div>
  </li>
);

const Marks: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-muted">
    {children}
  </div>
);
