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
export const FormattedText: React.FC<{
  text: string;
  className?: string;
  /** The same text can be read right here already, so only links and boxes are announced. */
  isCopy?: boolean;
  /** Without it, boxes are only shown. */
  onTick?: ((at: number, isDone: boolean) => void) | undefined;
}> = ({ text, className = "", isCopy = false, onTick }) => {
  const blocks = useMemo(() => readBlocks(text), [text]);

  return (
    <div className={`min-w-0 space-y-2 [overflow-wrap:anywhere] ${className}`}>
      {blocks.map((block, index) => {
        if (block.kind === "code") {
          return (
            <pre
              key={index}
              // Reached with Tab, so that a long line can be scrolled without a mouse.
              tabIndex={isCopy ? undefined : 0}
              aria-hidden={isCopy}
              className={`${CODE} px-3 py-2 leading-relaxed ${
                isCopy ? "whitespace-pre-wrap" : "overflow-x-auto [overflow-wrap:normal]"
              }`}
            >
              {block.text}
            </pre>
          );
        }
        if (block.kind === "list") {
          return (
            <ul key={index} role="list" className="space-y-1">
              {block.entries.map((entry, at) => (
                <Entry key={at} entry={entry} isCopy={isCopy} onTick={onTick} />
              ))}
            </ul>
          );
        }
        return (
          <p
            key={index}
            className={`whitespace-pre-wrap ${block.kind === "heading" ? "font-semibold text-ink" : ""}`}
          >
            <Runs runs={block.runs} isCopy={isCopy} />
          </p>
        );
      })}
    </div>
  );
};

const Entry: React.FC<{
  entry: ListEntry;
  isCopy: boolean;
  onTick: ((at: number, isDone: boolean) => void) | undefined;
}> = ({ entry: { depth, number, isDone, tickAt, runs }, isCopy, onTick }) => (
  <li className={`flex gap-2 ${INDENTS[depth]}`}>
    {isDone === null ? (
      <span aria-hidden={isCopy || number === null} className="min-w-3 shrink-0 text-ink-muted">
        {number ?? "•"}
      </span>
    ) : onTick && tickAt !== null ? (
      // The space around the box can be hit too, which a finger needs.
      <label className="-m-1.5 flex h-[calc(1lh+0.75rem)] shrink-0 cursor-pointer items-center p-1.5">
        <input
          type="checkbox"
          checked={isDone}
          aria-label={plainText(runs)}
          onChange={(event) => onTick(tickAt, event.target.checked)}
          className="h-4 w-4 cursor-pointer accent-cool"
        />
      </label>
    ) : (
      <Tick isDone={isDone} />
    )}
    <span className={`min-w-0 whitespace-pre-wrap ${isDone ? "text-ink-muted" : ""}`}>
      <Runs runs={runs} isCopy={isCopy} />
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

const plainText = (runs: Run[]): string =>
  runs.map((run) => (run.kind === "bold" ? plainText(run.runs) : run.text)).join("");

const Runs: React.FC<{ runs: Run[]; isCopy: boolean }> = ({ runs, isCopy }) => (
  <>
    {runs.map((run, index) => {
      if (run.kind === "code") {
        return (
          <code key={index} aria-hidden={isCopy} className={`${CODE} px-1 py-0.5`}>
            {run.text}
          </code>
        );
      }
      if (run.kind === "bold") {
        return (
          <strong key={index} className="font-semibold">
            <Runs runs={run.runs} isCopy={isCopy} />
          </strong>
        );
      }
      return <LinkedText key={index} text={run.text} isCopy={isCopy} />;
    })}
  </>
);
