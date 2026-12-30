import React, { useEffect, useMemo } from "react";

import { useItemRefs } from "../../context/ItemRefsContext";
import { RouteLink } from "../../context/NavigateContext";
import { keysIn, splitText } from "../../services/text-links";

const LINK = "underline decoration-line-strong underline-offset-2 hover:decoration-ink";

/**
 * What somebody wrote, with its web addresses and the keys of items as links. The
 * rest stays plain text, whatever it looks like.
 */
export const LinkedText: React.FC<{
  text: string;
  /** The same text can be read right here already, so only the links are announced. */
  isCopy?: boolean;
}> = ({ text, isCopy = false }) => {
  const { workspaceId, refs, ask } = useItemRefs();
  const pieces = useMemo(() => splitText(text), [text]);

  useEffect(() => {
    const keys = keysIn(text);
    if (keys.length > 0) ask(keys);
  }, [text, ask]);

  return (
    <>
      {pieces.map((piece, index) => {
        if (piece.kind === "url") {
          return (
            <a
              key={index}
              href={piece.href}
              target="_blank"
              rel="noopener noreferrer"
              className={`${LINK} [overflow-wrap:anywhere]`}
            >
              {piece.text}
            </a>
          );
        }
        const item = piece.kind === "key" ? refs.get(piece.text) : undefined;
        if (item) {
          return (
            <RouteLink
              key={index}
              to={{
                kind: "work-item",
                workspaceId,
                projectId: item.projectId,
                itemId: item.id,
              }}
              title={item.title}
              className={`${LINK} whitespace-nowrap`}
            >
              {piece.text}
            </RouteLink>
          );
        }
        return isCopy ? (
          <span key={index} aria-hidden="true">
            {piece.text}
          </span>
        ) : (
          <React.Fragment key={index}>{piece.text}</React.Fragment>
        );
      })}
    </>
  );
};
