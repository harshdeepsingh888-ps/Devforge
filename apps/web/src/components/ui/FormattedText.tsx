import React, { useMemo } from "react";
import { Square, SquareCheck } from "lucide-react";

import { readBlocks, type ListEntry, type Run } from "../../services/formatted-text";
import { LinkedText } from "./LinkedText";

const CODE = "rounded bg-subtle font-mono text-[0.92em]";
const INDENTS = ["", "pl-5", "pl-10", "pl-[60px]", "pl-20"];

/**
 * A longer text that somebody wrote, with its lists, code and links. It holds blocks,
 * so it cannot stand inside a paragraph.
 */
export const FormattedText: React.FC<{ text: string; className?: string }> = ({
  text,
  className = "",
}) => {
  const blocks = useMemo(() => readBlocks(text), [text]);

  return (
    <div className={`min-w-0 space-y-2 [overflow-wrap:anywhere] ${className}`}>
      {blocks.map((block, index) => {
        if (block.kind === "code") {
          return (
            <pre
              key={index}
              // Reached with Tab, so that a long line can be scrolled without a mouse.
              tabIndex={0}
              className={`${CODE} overflow-x-auto px-3 py-2 leading-relaxed [overflow-wrap:normal]`}
            >
              {block.text}
            </pre>
          );
        }
        if (block.kind === "list") {
          return (
            <ul key={index} role="list" className="space-y-1">
              {block.entries.map((entry, at) => (
                <Entry key={at} entry={entry} />
              ))}
            </ul>
          );
        }
        return (
          <p
            key={index}
            className={`whitespace-pre-wrap ${block.kind === "heading" ? "font-semibold text-ink" : ""}`}
          >
            <Runs runs={block.runs} />
          </p>
        );
      })}
    </div>
  );
};

const Entry: React.FC<{ entry: ListEntry }> = ({ entry: { depth, number, isDone, runs } }) => (
  <li className={`flex gap-2 ${INDENTS[depth]}`}>
    {isDone === null ? (
      <span aria-hidden={number === null} className="min-w-3 shrink-0 text-ink-muted">
        {number ?? "•"}
      </span>
    ) : (
      <Tick isDone={isDone} />
    )}
    <span className={`min-w-0 whitespace-pre-wrap ${isDone ? "text-ink-muted" : ""}`}>
      <Runs runs={runs} />
    </span>
  </li>
);

const Tick: React.FC<{ isDone: boolean }> = ({ isDone }) => {
  const Icon = isDone ? SquareCheck : Square;
  return (
    <span role="img" aria-label={isDone ? "Done" : "Not done"} className="flex h-[1lh] shrink-0 items-center">
      <Icon className={`h-4 w-4 ${isDone ? "text-cool" : "text-ink-muted"}`} aria-hidden="true" />
    </span>
  );
};

const Runs: React.FC<{ runs: Run[] }> = ({ runs }) => (
  <>
    {runs.map((run, index) => {
      if (run.kind === "code") {
        return (
          <code key={index} className={`${CODE} px-1 py-0.5`}>
            {run.text}
          </code>
        );
      }
      if (run.kind === "bold") {
        return (
          <strong key={index} className="font-semibold">
            <Runs runs={run.runs} />
          </strong>
        );
      }
      return <LinkedText key={index} text={run.text} />;
    })}
  </>
);
