/** What was chosen to be done next comes first, the last choice on top. */
export const byChosenNext = (
  a: { nextSince: string | null },
  b: { nextSince: string | null },
): number => (b.nextSince ?? "").localeCompare(a.nextSince ?? "");
