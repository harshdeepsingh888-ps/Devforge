/*
 * How a person is shown when all the UI has is a name: initials and a colour.
 * Pure, so it is testable under node --test like the other service modules.
 */

/**
 * Two letters for a name: the first letters of the first and last word, or the
 * first two letters of a single word. Never empty, so an avatar is never blank.
 */
export function initialsOf(name: string | null | undefined): string {
  const words = (name ?? "").trim().split(/\s+/).filter(Boolean);

  if (words.length === 0) {
    return "?";
  }

  const letters = (word: string): string[] => Array.from(word);

  if (words.length === 1) {
    return letters(words[0]).slice(0, 2).join("").toUpperCase();
  }

  const first = letters(words[0])[0];
  const last = letters(words[words.length - 1])[0];

  return `${first}${last}`.toUpperCase();
}

/**
 * Avatar backgrounds. Each one keeps white text above 4.5:1, so initials are
 * readable in both themes without a per-theme variant.
 */
export const AVATAR_TONES: readonly string[] = [
  "bg-[#1F5C45]", // pine
  "bg-[#8A6A32]", // brass
  "bg-[#4B6A8A]", // slate
  "bg-[#7A4B6A]", // plum
  "bg-[#A4543F]", // clay
  "bg-[#3F7A7A]", // teal
];

/**
 * A stable colour for a key (a user id, or a name when there is no id). The
 * same person is the same colour on every screen and every visit.
 */
export function avatarTone(key: string): string {
  let hash = 5381;

  for (const char of key) {
    hash = ((hash << 5) + hash + (char.codePointAt(0) ?? 0)) | 0;
  }

  return AVATAR_TONES[Math.abs(hash) % AVATAR_TONES.length];
}
