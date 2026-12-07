/*
 * Decides what an address's work item means, given what has loaded. Pure, so
 * every case is testable under node --test.
 *
 * Like the workspace and project, the item in an address is only a hint. It
 * is "open" only if it is in the list the server returned for this project,
 * so an id that does not exist, one in another project and one the user may
 * not see all come out the same way: "missing".
 */

export type ItemSelection<T> =
  /** The address names no work item. */
  | { state: "none" }
  /** The project's items have not arrived yet: say nothing, change nothing. */
  | { state: "waiting" }
  | { state: "open"; item: T }
  /** The items have loaded and this id is not among them. */
  | { state: "missing" };

export interface ResolveSelectedItemInput<T> {
  selectedItemId: string | null;
  items: readonly T[];
  /**
   * The project id `items` belongs to, or null while nothing has loaded. The
   * screen stays mounted while the project changes, so without this the
   * previous project's items would be read as the new project's, and a valid
   * link would be called missing for the one render before its items arrive.
   */
  itemsLoadedFor: string | null;
  projectId: string;
}

export function resolveSelectedItem<T extends { id: string }>(
  input: ResolveSelectedItemInput<T>,
): ItemSelection<T> {
  const { selectedItemId, items, itemsLoadedFor, projectId } = input;

  if (selectedItemId === null) {
    return { state: "none" };
  }

  if (itemsLoadedFor !== projectId) {
    return { state: "waiting" };
  }

  const item = items.find((candidate) => candidate.id === selectedItemId);

  return item ? { state: "open", item } : { state: "missing" };
}
