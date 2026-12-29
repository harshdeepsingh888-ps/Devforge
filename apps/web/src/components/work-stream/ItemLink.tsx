import React from "react";

import type { WorkItem } from "../../types/api.types";

/**
 * An item's title as a real link that covers the card or row it is in. A plain
 * click opens the item here; any other click is left to the browser, so
 * "open in a new tab" works.
 */
export const ItemLink: React.FC<{
  item: WorkItem;
  href: string;
  onOpen: (item: WorkItem) => void;
  className?: string;
}> = ({ item, href, onOpen, className = "" }) => (
  <a
    href={href}
    // The card is what is dragged, not its link.
    draggable={false}
    onClick={(event) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      onOpen(item);
    }}
    className={`focus-visible:outline-none after:absolute after:inset-0 after:rounded focus-visible:after:outline focus-visible:after:outline-2 focus-visible:after:outline-focus ${className}`}
  >
    {item.title}
  </a>
);
