import type React from "react";

/**
 * A real link that still navigates inside the app. Modified clicks (new tab,
 * new window) and middle clicks keep their browser behaviour.
 */
export const inApp =
  (go: () => void) =>
  (event: React.MouseEvent<HTMLAnchorElement>): void => {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }

    event.preventDefault();
    go();
  };
