import React, { useState } from "react";

import { api } from "../../api/api";
import { COMMENT_MAX_LENGTH } from "../../services/comments";
import type { WorkItem } from "../../types/api.types";
import { Dialog } from "../ui/Dialog";
import { GrowingText } from "../ui/GrowingText";
import { TooLong } from "../ui/TooLong";
import { ALERT, BUTTON_PRIMARY, BUTTON_SECONDARY } from "../ui/controls";

/** Decides against an item, and keeps why for whoever wonders later. */
export const DropItemDialog: React.FC<{
  workspaceId: string;
  item: WorkItem;
  /** Open items in it, which stay as they are. */
  openInside: number;
  onClose: () => void;
  onDropped: (item: WorkItem) => void;
}> = ({ workspaceId, item, openInside, onClose, onDropped }) => {
  const [reason, setReason] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isTooLong = reason.trim().length > COMMENT_MAX_LENGTH;

  const drop = async (): Promise<void> => {
    if (isTooLong || isSaving) return;
    setIsSaving(true);
    setError(null);
    try {
      onDropped(await api.dropWorkItem(workspaceId, item.id, reason.trim()));
    } catch (err) {
      setError(err instanceof Error ? err.message : "The item could not be changed.");
      setIsSaving(false);
    }
  };

  return (
    <Dialog title="Decide against this item?" onClose={onClose} locked={isSaving}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void drop();
        }}
      >
        <p className="break-words font-medium">{item.title}</p>
        <p className="mt-1 text-ink-secondary">
          It leaves the board and counts neither as done nor as open. You find it in the list and
          can take it up again.
        </p>
        {openInside > 0 && (
          <p className="mt-3 text-ink-secondary">
            {openInside === 1 ? "The open item" : `The ${openInside} open items`} in it{" "}
            {openInside === 1 ? "stays" : "stay"} on the board.
          </p>
        )}
        <label className="mt-4 block">
          <span className="mb-1 block text-[13px] text-ink-secondary">Why not? (optional)</span>
          <GrowingText
            data-first-field
            value={reason}
            disabled={isSaving}
            onChange={(event) => setReason(event.target.value)}
            className="field min-h-20"
          />
        </label>
        <TooLong text={reason.trim()} limit={COMMENT_MAX_LENGTH} />
        {error && (
          <p role="alert" className={`${ALERT} mt-4`}>
            {error}
          </p>
        )}
        <div className="mt-6 flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={isSaving} className={BUTTON_SECONDARY}>
            Cancel
          </button>
          <button type="submit" disabled={isSaving || isTooLong} className={BUTTON_PRIMARY}>
            {isSaving ? "Saving…" : "Won't do"}
          </button>
        </div>
      </form>
    </Dialog>
  );
};
