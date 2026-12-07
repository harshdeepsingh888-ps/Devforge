/*
 * A marker kept in the History API's per-entry state.
 *
 * Opening a work item from the project pushes an entry. Closing it should
 * then go back, so the back button does not return to the item the user just
 * closed. But an item opened from a shared link has nothing of ours below it:
 * going back would leave the app. The marker tells the two apart: it is set
 * on an entry the app pushed from the project, so the entry below is the
 * project.
 *
 * It survives a refresh (history state does), which is right: the entry
 * below is still the project.
 */

const OPENED_FROM_PROJECT = "devforgeOpenedFromProject";

/** The state to push when opening an item from the project. */
export function openedFromProjectState(): Record<string, true> {
  return { [OPENED_FROM_PROJECT]: true };
}

/** True when the entry carrying `state` was pushed by the app from the project. */
export function wasOpenedFromProject(state: unknown): boolean {
  return (
    typeof state === "object" &&
    state !== null &&
    (state as Record<string, unknown>)[OPENED_FROM_PROJECT] === true
  );
}
