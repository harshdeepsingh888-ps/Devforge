import React, { useState } from "react";

import { api } from "../../api/api";
import type { WorkItem } from "../../types/api.types";
import { Dialog } from "../ui/Dialog";
import { ALERT, BUTTON_DANGER, BUTTON_SECONDARY } from "../ui/controls";

export const DeleteItemDialog: React.FC<{
  workspaceId: string;
  projectId: string;
  item: WorkItem;
  onClose: () => void;
  onDeleted: (itemId: string) => void;
}> = ({ workspaceId, projectId, item, onClose, onDeleted }) => {
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleDelete = async (): Promise<void> => {
    setIsDeleting(true);
    setError(null);
    try {
      await api.deleteWorkItem(workspaceId, projectId, item.id);
      onDeleted(item.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The item could not be deleted.");
      setIsDeleting(false);
    }
  };

  return (
    <Dialog title="Delete this item?" onClose={onClose} locked={isDeleting}>
      <p className="break-words font-medium">{item.title}</p>
      <p className="mt-1 text-ink-secondary">This cannot be undone.</p>
      {error && (
        <p role="alert" className={`${ALERT} mt-4`}>
          {error}
        </p>
      )}
      <div className="mt-6 flex justify-end gap-2">
        <button type="button" onClick={onClose} disabled={isDeleting} className={BUTTON_SECONDARY}>
          Cancel
        </button>
        <button
          type="button"
          onClick={() => void handleDelete()}
          disabled={isDeleting}
          className={BUTTON_DANGER}
        >
          {isDeleting ? "Deleting…" : "Delete item"}
        </button>
      </div>
    </Dialog>
  );
};
