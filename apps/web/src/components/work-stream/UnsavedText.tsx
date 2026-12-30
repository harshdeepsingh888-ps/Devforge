import React from "react";

import type { useEditedText } from "../../hooks/useEditedText";
import { BUTTON_QUIET, BUTTON_SECONDARY } from "../ui/controls";

/** What to do with a text that was not saved. Nothing while there is none. */
export const UnsavedText: React.FC<{
  field: "title" | "description";
  edited: ReturnType<typeof useEditedText>;
}> = ({ field, edited }) => {
  const { newer, isLeftover } = edited;
  if (newer === null && !isLeftover) return null;

  return (
    <div role="alert" className="mt-2 rounded-md border border-line bg-surface p-3">
      {newer !== null ? (
        <>
          <p className="font-medium">
            Someone changed the {field} while you were writing. Yours is not saved.
          </p>
          <p className="mt-2 text-[13px] text-ink-muted">The {field} is now:</p>
          <p className="mt-0.5 max-h-60 overflow-y-auto whitespace-pre-wrap text-ink-secondary [overflow-wrap:anywhere]">
            {newer || "Empty"}
          </p>
        </>
      ) : (
        <p>You left this {field} here without saving it.</p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={edited.saveAnyway} className={BUTTON_SECONDARY}>
          {newer !== null ? "Replace it with mine" : "Save it"}
        </button>
        <button type="button" onClick={edited.discard} className={BUTTON_QUIET}>
          {newer !== null ? "Keep theirs" : "Discard it"}
        </button>
      </div>
    </div>
  );
};
