import React, { useState } from "react";

import { RouteLink } from "../../context/NavigateContext";
import { formatWhen } from "../../services/activity-labels";
import { daysAgo, finishedAsText, firstOfLast } from "../../services/standing";
import type { FinishedItem } from "../../types/api.types";
import { BUTTON_SECONDARY } from "../ui/controls";

const PERIODS = [7, 30] as const;

/** What got done lately, to look at and to tell others. */
export const FinishedList: React.FC<{
  finished: readonly FinishedItem[];
  writtenDownDone: number;
  projectName: string;
  workspaceId: string;
  projectId: string;
}> = ({ finished, writtenDownDone, projectName, workspaceId, projectId }) => {
  const [days, setDays] = useState<(typeof PERIODS)[number]>(7);
  const [copied, setCopied] = useState<"yes" | "failed" | null>(null);
  const from = firstOfLast(days);
  const shown = finished.filter(({ at }) => Date.parse(at) >= from.getTime());
  const text = finishedAsText(projectName, shown, from);

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied("yes");
    } catch {
      setCopied("failed");
    }
  };

  return (
    <section aria-labelledby="finished">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h2 id="finished" className="font-display text-base">
          Finished
        </h2>
        <div role="group" aria-label="How far back" className="flex gap-1">
          {PERIODS.map((period) => (
            <button
              key={period}
              type="button"
              aria-pressed={period === days}
              onClick={() => {
                setDays(period);
                setCopied(null);
              }}
              className={`min-h-9 rounded px-2 text-[13px] md:min-h-7 ${
                period === days ? "bg-subtle text-ink" : "text-ink-muted hover:text-ink"
              }`}
            >
              Last {period} days
            </button>
          ))}
        </div>
        {shown.length > 0 && (
          <button
            type="button"
            onClick={() => void copy()}
            className={`${BUTTON_SECONDARY} ml-auto`}
          >
            {copied === "yes" ? "Copied" : "Copy as text"}
          </button>
        )}
      </div>
      <p role="status" className="sr-only">
        {copied === "yes" ? "The list is copied" : ""}
      </p>
      {copied === "failed" && (
        <div role="alert" className="mt-2">
          <p className="text-[13px] text-danger">
            The browser did not allow copying. Select the text and copy it yourself.
          </p>
          <textarea
            readOnly
            aria-label="Finished work as text"
            value={text}
            rows={Math.min(shown.length + 1, 8)}
            onFocus={(event) => event.target.select()}
            className="field mt-2 w-full"
          />
        </div>
      )}
      {shown.length === 0 ? (
        <p className="mt-2 text-[13px] text-ink-muted">Nothing in the last {days} days.</p>
      ) : (
        <ul className="mt-2 divide-y divide-line border-y border-line">
          {shown.map((item) => (
            <li key={item.id} className="py-3">
              <RouteLink
                to={{ kind: "work-item", workspaceId, projectId, itemId: item.id }}
                className="font-medium [overflow-wrap:anywhere] hover:underline"
              >
                {item.title}
              </RouteLink>
              <p className="mt-0.5 text-[13px] text-ink-muted">
                {item.key}, {formatWhen(item.at)} ({daysAgo(item.at)})
                {item.assignee && `, ${item.assignee}`}
              </p>
            </li>
          ))}
        </ul>
      )}
      {writtenDownDone > 0 && (
        <p className="mt-2 text-[13px] text-ink-muted">
          {writtenDownDone === 1
            ? "1 more was written down as done already, so nobody knows when it was finished."
            : `${writtenDownDone} more were written down as done already, so nobody knows when they were finished.`}
        </p>
      )}
    </section>
  );
};
