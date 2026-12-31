/* The few marks people already type to give a text some shape: bold, code, headings,
   lists and checklists. No React, and never any HTML. Whatever is not one of these marks
   stays as it was written. */

export type Run =
  /** Can still have web addresses and keys of items in it. */
  | { kind: "plain"; text: string }
  | { kind: "code"; text: string }
  | { kind: "bold"; runs: Run[] };

export interface ListEntry {
  /** 0 for an entry of the list itself, 1 for one below another, and so on. */
  depth: number;
  /** The number as it was written, or null for a dot. */
  number: string | null;
  /** Null when it is not something to tick off. */
  isDone: boolean | null;
  /** Where in the text the sign between its brackets is. */
  tickAt: number | null;
  runs: Run[];
}

export type Block =
  | { kind: "text"; runs: Run[] }
  | { kind: "heading"; runs: Run[] }
  | { kind: "code"; text: string }
  | { kind: "list"; entries: ListEntry[] };

const LINE_END = /\r\n?|\n/g;
const FENCE = /^[ \t]*(`{3,})[^`]*$/;
const HEADING = /^#{1,3}[ \t]+(\S.*)$/;
const ENTRY = /^([ \t]*)(?:[-*]|(\d{1,3}[.)]))[ \t]+(\S.*)$/;
const TICK = /^\[([ xX])\][ \t]+(\S.*)$/;
const MAX_DEPTH = 4;
/** Up to the sign in the brackets of a checkbox. */
const BOX = /^([ \t]*(?:[-*]|\d{1,3}[.)])[ \t]+\[)[ xX](?=\][ \t])/gm;

/** An address is matched only to be passed over: marks inside it are a part of it. */
const MARKS = /https?:\/\/[^\s<>"“”]+|`([^`\n]+)`|\*\*([^\s*](?:[^*\n]*[^\s*])?)\*\*/g;

function readRuns(text: string, isBold = false): Run[] {
  const runs: Run[] = [];
  let done = 0;
  for (const match of text.matchAll(MARKS)) {
    const [whole, code, bold] = match;
    if (code === undefined && (bold === undefined || isBold)) continue;

    if (match.index > done) runs.push({ kind: "plain", text: text.slice(done, match.index) });
    runs.push(
      code !== undefined ? { kind: "code", text: code } : { kind: "bold", runs: readRuns(bold!, true) },
    );
    done = match.index + whole.length;
  }
  if (done < text.length) runs.push({ kind: "plain", text: text.slice(done) });
  return runs;
}

const widthOf = (indent: string): number => indent.replace(/\t/g, "    ").length;

export function readBlocks(text: string): Block[] {
  const lines: string[] = [];
  const starts: number[] = [];
  let lineStart = 0;
  for (const end of text.matchAll(LINE_END)) {
    lines.push(text.slice(lineStart, end.index));
    starts.push(lineStart);
    lineStart = end.index + end[0].length;
  }
  lines.push(text.slice(lineStart));
  starts.push(lineStart);

  const blocks: Block[] = [];
  /** Lines without a mark, until one with a mark comes. */
  let plain: string[] = [];
  /** How far the entries above the current one are indented. */
  let indents: number[] = [];
  /** The last entry's lines, while further ones can belong to it. */
  let open: { entry: ListEntry; lines: string[] } | null = null;

  const closeEntry = (): void => {
    if (open) open.entry.runs = readRuns(open.lines.join("\n"));
    open = null;
  };
  const closePlain = (isLast = false): void => {
    // The space around lists and code is not made of empty lines. A text that has no
    // marks at all keeps every one of them.
    if (!isLast || blocks.length > 0) {
      while (plain.length > 0 && !plain[0]!.trim()) plain.shift();
      while (plain.length > 0 && !plain.at(-1)!.trim()) plain.pop();
    }
    if (plain.length > 0) blocks.push({ kind: "text", runs: readRuns(plain.join("\n")) });
    plain = [];
  };

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!;

    const fence = FENCE.exec(line)?.[1];
    if (fence) {
      closeEntry();
      closePlain();
      const code: string[] = [];
      for (index += 1; index < lines.length; index += 1) {
        const inside = lines[index]!;
        const end = FENCE.exec(inside)?.[1];
        if (end && end.length >= fence.length && inside.trim() === end) break;
        code.push(inside);
      }
      blocks.push({ kind: "code", text: code.join("\n") });
      continue;
    }

    const heading = HEADING.exec(line)?.[1];
    if (heading) {
      closeEntry();
      closePlain();
      blocks.push({ kind: "heading", runs: readRuns(heading) });
      continue;
    }

    const found = ENTRY.exec(line);
    if (found) {
      closeEntry();
      closePlain();
      const [, indent, number, content] = found;
      const last = blocks.at(-1);
      const list = last?.kind === "list" ? last : { kind: "list" as const, entries: [] };
      if (list !== last) {
        blocks.push(list);
        indents = [];
      }
      const width = widthOf(indent!);
      while (indents.length > 0 && indents.at(-1)! >= width) indents.pop();

      const tick = TICK.exec(content!);
      const entry: ListEntry = {
        depth: Math.min(indents.length, MAX_DEPTH),
        number: number ?? null,
        isDone: tick ? tick[1] !== " " : null,
        tickAt: tick ? starts[index]! + line.length - content!.length + 1 : null,
        runs: [],
      };
      indents.push(width);
      list.entries.push(entry);
      open = { entry, lines: [tick ? tick[2]! : content!] };
      continue;
    }

    // An indented line right below an entry goes on with it.
    if (open && /^[ \t]+\S/.test(line)) {
      open.lines.push(line.trim());
      continue;
    }
    closeEntry();
    plain.push(line);
  }
  closeEntry();
  closePlain(true);
  return blocks;
}

/** Whether a text looks any different from how it was written. */
export const hasMarks = (text: string): boolean =>
  readBlocks(text).some(
    (block) => block.kind !== "text" || block.runs.some(({ kind }) => kind !== "plain"),
  );

const plainRuns = (runs: readonly Run[]): string =>
  runs.map((run) => (run.kind === "bold" ? plainRuns(run.runs) : run.text)).join("");

/** The words alone, close together, for a place with room for only a few lines. */
export const withoutMarks = (text: string): string =>
  readBlocks(text)
    .flatMap((block) => {
      if (block.kind === "code") return [block.text];
      if (block.kind !== "list") return [plainRuns(block.runs)];
      return block.entries.map(({ number, runs }) => `${number ?? "•"} ${plainRuns(runs)}`);
    })
    .join("\n")
    .replace(/\n\s*\n/g, "\n")
    .trim();

/** The text with one box ticked or not, and nothing else changed. */
export const setTick = (text: string, at: number, isDone: boolean): string =>
  text.slice(0, at) + (isDone ? "x" : " ") + text.slice(at + 1);

/** Whether only boxes were ticked between two texts. */
export const isOnlyTicks = (before: string, after: string): boolean =>
  before !== after && before.replace(BOX, "$1 ") === after.replace(BOX, "$1 ");
