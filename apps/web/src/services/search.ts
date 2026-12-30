/* Showing where a searched word stands in a text. No React. */

/** So that Ctrl+K finds the field when the page is open already. */
export const SEARCH_FIELD_ID = "search-everywhere";

/** Ctrl+K, and on a Mac ⌘K: there Ctrl+K deletes to the end of the line. */
export const IS_MAC = /Mac|iPhone|iPad/.test(globalThis.navigator?.platform ?? "");

export const SEARCH_TEXT_MIN = 2;
export const SEARCH_TEXT_MAX = 200;

/** The text in pieces, so that the words somebody searched for can stand out. */
export function markWords(text: string, search: string): { text: string; isMatch: boolean }[] {
  const words = search.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [{ text, isMatch: false }];

  // The longest first: of "check" and "checkout" the whole word is meant.
  const patterns = words
    .sort((a, b) => b.length - a.length)
    .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return text
    .split(new RegExp(`(${patterns.join("|")})`, "gi"))
    .map((piece, index) => ({ text: piece, isMatch: index % 2 === 1 }))
    .filter((piece) => piece.text !== "");
}
