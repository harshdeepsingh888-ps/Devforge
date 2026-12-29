import React, { useState } from "react";

import { api } from "../../api/api";
import type { ConnectedRepository } from "../../types/api.types";
import { Dialog } from "../ui/Dialog";
import { ALERT, BUTTON_DANGER, BUTTON_SECONDARY } from "../ui/controls";

/** Only offered while nothing came through, so no commit is ever lost here. */
export const RemoveRepositoryDialog: React.FC<{
  workspaceId: string;
  repository: ConnectedRepository;
  onClose: () => void;
  onRemoved: () => void;
}> = ({ workspaceId, repository, onClose, onRemoved }) => {
  const [isRemoving, setIsRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleRemove = async (): Promise<void> => {
    setIsRemoving(true);
    setError(null);
    try {
      await api.removeRepository(workspaceId, repository.id);
      onRemoved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The repository could not be removed.");
      setIsRemoving(false);
    }
  };

  return (
    <Dialog title="Remove this repository?" onClose={onClose} locked={isRemoving}>
      <p className="font-medium [overflow-wrap:anywhere]">{repository.name}</p>
      <p className="mt-1 text-ink-secondary">
        It has no commits here, so nothing is lost. If you connect it again it gets a new
        secret. A webhook you already added on GitHub has to be deleted there.
      </p>
      {error && (
        <p role="alert" className={`${ALERT} mt-4`}>
          {error}
        </p>
      )}
      <div className="mt-6 flex justify-end gap-2">
        <button type="button" onClick={onClose} disabled={isRemoving} className={BUTTON_SECONDARY}>
          Cancel
        </button>
        <button
          type="button"
          onClick={() => void handleRemove()}
          disabled={isRemoving}
          className={BUTTON_DANGER}
        >
          {isRemoving ? "Removing…" : "Remove repository"}
        </button>
      </div>
    </Dialog>
  );
};
