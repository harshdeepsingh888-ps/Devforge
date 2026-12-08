/*
 * Readable names for the API's enum values ("IN_PROGRESS" is a code, not
 * something to show a person). Pure, so it is testable under node --test.
 */

/** "BUG" -> "Bug", "IN_PROGRESS" -> "In progress". Anything else passes through tidied. */
export function sentenceCase(value: string | null | undefined): string {
  const text = (value ?? "").replace(/[_-]+/g, " ").trim().toLowerCase();

  return text ? text.charAt(0).toUpperCase() + text.slice(1) : "";
}

export function typeLabel(type: string | null | undefined): string {
  return sentenceCase(type || "TASK");
}

export function priorityLabel(priority: string | null | undefined): string {
  return sentenceCase(priority || "MEDIUM");
}

export function roleLabel(role: string | null | undefined): string {
  return sentenceCase(role);
}
