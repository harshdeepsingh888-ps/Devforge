/** What is due first comes first; without a date it can wait. Days written 2027-01-31 sort like text. */
export const byDueDate = (a: { dueDate: string | null }, b: { dueDate: string | null }): number =>
  (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999");
