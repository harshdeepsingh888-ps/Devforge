/* Finding the links in what people wrote. No React, and never any HTML: the text comes
   back in pieces, and whoever shows them decides what each becomes. */

export type TextPiece =
  | { kind: "text"; text: string }
  | { kind: "url"; text: string; href: string }
  /** Looks like an item's key. Whether there is such an item only the server knows. */
  | { kind: "key"; text: string };

/**
 * Only a web address: "javascript:" and the like are never a link. The sign before a key
 * is a part of the match, because older Safari cannot read a pattern that looks behind.
 */
const URL_OR_KEY = /(https?:\/\/[^\s<>"“”]+)|(^|[^\p{L}\p{N}_/-])([A-Z][A-Z0-9]{1,9}-[1-9]\d{0,8})(?![\p{L}\p{N}_-])/gu;

/** A sentence's own full stop or bracket is not a part of the address. */
function withoutSentenceEnd(url: string): string {
  let end = url.length;
  for (;;) {
    const last = url[end - 1]!;
    const opened = url.slice(0, end).split("(").length;
    const closed = url.slice(0, end).split(")").length;
    if (/[.,;:!?'’*]/.test(last) || (last === ")" && closed > opened)) end -= 1;
    else return url.slice(0, end);
  }
}

function hrefOf(url: string): string | null {
  try {
    const { protocol, href, hostname } = new URL(url);
    return hostname && (protocol === "https:" || protocol === "http:") ? href : null;
  } catch {
    return null;
  }
}

export function splitText(text: string): TextPiece[] {
  const pieces: TextPiece[] = [];
  let done = 0;
  const pushText = (until: number): void => {
    if (until > done) pieces.push({ kind: "text", text: text.slice(done, until) });
  };

  for (const match of text.matchAll(URL_OR_KEY)) {
    const url = match[1] && withoutSentenceEnd(match[1]);
    const href = url && hrefOf(url);
    if (url && !href) continue;

    const start = match.index + (match[2]?.length ?? 0);
    pushText(start);
    if (url && href) pieces.push({ kind: "url", text: url, href });
    else pieces.push({ kind: "key", text: match[3]! });
    done = start + pieces.at(-1)!.text.length;
  }
  pushText(text.length);
  return pieces;
}

/** Each key once. */
export const keysIn = (text: string): string[] => [
  ...new Set(splitText(text).flatMap((piece) => (piece.kind === "key" ? [piece.text] : []))),
];
