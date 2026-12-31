/* How long a text may be. A field lets a longer one in and says so: cutting it would
   lose the end of what someone pasted without a word. No React. */

export const TITLE_MAX_LENGTH = 255;
export const PROJECT_ABOUT_MAX_LENGTH = 5_000;
export const DECISION_PROSE_MAX_LENGTH = 8_000;

const words = (count: number): string => count.toLocaleString("en-US");

/** Null when it fits. */
export function tooLongMessage(text: string, limit: number): string | null {
  const over = text.length - limit;
  return over <= 0
    ? null
    : `${words(over)} ${over === 1 ? "character" : "characters"} too long. At most ${words(limit)} fit.`;
}
