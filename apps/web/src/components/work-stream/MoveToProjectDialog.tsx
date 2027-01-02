import React, { useState } from "react";

import { api } from "../../api/api";
import type { Project, WorkItem } from "../../types/api.types";
import { Dialog } from "../ui/Dialog";
import { ALERT, BUTTON_PRIMARY, BUTTON_SECONDARY } from "../ui/controls";

/** Says first what changes and what stays. Why an item cannot go is up to the server. */
export const MoveToProjectDialog: React.FC<{
  workspaceId: string;
  item: WorkItem;
  /** Where it can go. At least one. */
  targets: Project[];
  onClose: () => void;
  onMoved: (item: WorkItem) => void;
}> = ({ workspaceId, item, targets, onClose, onMoved }) => {
  const [targetId, setTargetId] = useState(targets.length === 1 ? targets[0]!.id : "");
  const [isMoving, setIsMoving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const move = async (): Promise<void> => {
    if (!targetId || isMoving) return;
    setIsMoving(true);
    setError(null);
    try {
      onMoved(await api.moveToProject(workspaceId, item.id, targetId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "The item could not be moved.");
      setIsMoving(false);
    }
  };

  return (
    <Dialog title="Move to another project" onClose={onClose} locked={isMoving}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void move();
        }}
      >
        <p className="break-words font-medium">{item.title}</p>
        <label className="mt-4 block">
          <span className="mb-1 block text-[13px] text-ink-secondary">Project</span>
          <select
            data-first-field
            value={targetId}
            required
            disabled={isMoving}
            onChange={(event) => {
              setTargetId(event.target.value);
              setError(null);
            }}
            className="field"
          >
            <option value="" disabled>
              Choose a project
            </option>
            {targets.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <p className="mt-3 text-ink-secondary">
          It gets a new key there. {item.key} still leads to it, in links and in commit messages.
          Its comments and history go along.
        </p>
        {error && (
          <p role="alert" className={`${ALERT} mt-4`}>
            {error}
          </p>
        )}
        <div className="mt-6 flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={isMoving} className={BUTTON_SECONDARY}>
            Cancel
          </button>
          <button type="submit" disabled={isMoving || !targetId} className={BUTTON_PRIMARY}>
            {isMoving ? "Moving…" : "Move"}
          </button>
        </div>
      </form>
    </Dialog>
  );
};
