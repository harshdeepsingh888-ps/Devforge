/** Used when a name has too few Latin letters to make a key from. */
const FALLBACK_KEY = "PRJ";

/**
 * The short key a project's work items carry ("Checkout Revamp" gives CR, so
 * its items are CR-1, CR-2, ...): the initials of a name with several words,
 * otherwise the first three letters. Always starts with a letter.
 *
 * The migration that introduced keys repeats these rules in SQL for the
 * projects that existed then (20261222180000_item_keys).
 */
export function deriveProjectKey(name: string): string {
  const words =
    name
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toUpperCase()
      .match(/[A-Z0-9]+/g) ?? [];

  const initials = words
    .map((word) => word[0])
    .join("")
    .replace(/^[0-9]+/, "")
    .slice(0, 4);
  if (initials.length >= 2) return initials;

  const compact = words.join("").replace(/^[0-9]+/, "").slice(0, 3);
  if (compact.length >= 2) return compact;

  return FALLBACK_KEY;
}

/** The key itself, or the first of KEY2, KEY3, ... that is not taken. */
export function firstFreeKey(
  base: string,
  taken: ReadonlySet<string>,
): string {
  let candidate = base;
  for (let suffix = 2; taken.has(candidate); suffix += 1) {
    candidate = `${base}${suffix}`;
  }
  return candidate;
}
