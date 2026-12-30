import type React from "react";

/**
 * For a list that saves as soon as something is picked. On Windows an arrow on the
 * closed list picks the next entry at once, which would be saved without being
 * chosen. This opens the list instead, as a Mac does.
 */
export function openOnArrow(event: React.KeyboardEvent<HTMLSelectElement>): void {
  if (!event.key.startsWith("Arrow") || !("showPicker" in event.currentTarget)) return;
  event.preventDefault();
  event.currentTarget.showPicker();
}
