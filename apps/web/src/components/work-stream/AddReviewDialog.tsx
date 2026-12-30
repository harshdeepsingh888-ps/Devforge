import React, { useState } from "react";

import { api } from "../../api/api";
import type { WorkflowDetails } from "../../types/api.types";
import { Dialog } from "../ui/Dialog";
import { ALERT, BUTTON_PRIMARY, BUTTON_SECONDARY } from "../ui/controls";

/** Asks first, because the column is there for everybody and stays. */
export const AddReviewDialog: React.FC<{
  workspaceId: string;
  workflowId: string;
  onClose: () => void;
  onAdded: (workflow: WorkflowDetails) => void;
}> = ({ workspaceId, workflowId, onClose, onAdded }) => {
  const [isAdding, setIsAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const add = async (): Promise<void> => {
    setIsAdding(true);
    setError(null);
    try {
      onAdded(await api.addReviewState(workspaceId, workflowId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "The column could not be added.");
      setIsAdding(false);
    }
  };

  return (
    <Dialog title="Add an In Review column?" onClose={onClose} locked={isAdding}>
      <p>
        For work that is written but not checked yet, such as a fix that still has to be tested.
        It comes between In Progress and Done. Using it is optional.
      </p>
      <p className="mt-3 text-ink-secondary">
        Every project of this workspace gets it, and it cannot be removed again.
      </p>
      {error && (
        <p role="alert" className={`${ALERT} mt-4`}>
          {error}
        </p>
      )}
      <div className="mt-6 flex justify-end gap-2">
        <button type="button" onClick={onClose} disabled={isAdding} className={BUTTON_SECONDARY}>
          Cancel
        </button>
        <button
          type="button"
          onClick={() => void add()}
          disabled={isAdding}
          className={BUTTON_PRIMARY}
        >
          {isAdding ? "Adding…" : "Add the column"}
        </button>
      </div>
    </Dialog>
  );
};
