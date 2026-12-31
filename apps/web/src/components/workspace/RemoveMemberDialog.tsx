import React, { useEffect, useState } from "react";

import { api } from "../../api/api";
import { canTakeWork } from "../../services/members";
import type { WorkspaceMember } from "../../types/api.types";
import { Dialog } from "../ui/Dialog";
import { ALERT, BUTTON_DANGER, BUTTON_SECONDARY } from "../ui/controls";

/** Says how much open work somebody has, and who gets it, before they are removed. */
export const RemoveMemberDialog: React.FC<{
  workspaceId: string;
  member: WorkspaceMember;
  members: WorkspaceMember[];
  onClose: () => void;
  onRemoved: () => void;
}> = ({ workspaceId, member, members, onClose, onRemoved }) => {
  const [openCount, setOpenCount] = useState<number | null>(null);
  const [handOverTo, setHandOverTo] = useState("");
  const [isRemoving, setIsRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = member.user.displayName;

  useEffect(() => {
    let isCurrent = true;
    api.countOpenItems(workspaceId, member.userId).then(
      (count) => isCurrent && setOpenCount(count),
      (err: unknown) =>
        isCurrent &&
        setError(err instanceof Error ? err.message : "Their open items could not be counted."),
    );
    return () => {
      isCurrent = false;
    };
  }, [workspaceId, member.userId]);

  const remove = async (): Promise<void> => {
    setIsRemoving(true);
    setError(null);
    try {
      await api.removeMember(workspaceId, member.userId, handOverTo || undefined);
      onRemoved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "They could not be removed.");
      setIsRemoving(false);
    }
  };

  return (
    <Dialog title={`Remove ${name}?`} onClose={onClose} locked={isRemoving}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void remove();
        }}
      >
        <p className="text-ink-secondary">
          They lose access to this workspace and its teams. What they finished and wrote stays.
        </p>
        {openCount === 0 && <p className="mt-3">No open item is assigned to them.</p>}
        {openCount !== null && openCount > 0 && (
          <label className="mt-4 block">
            <span className="mb-1 block text-[13px] text-ink-secondary">
              Who gets their {openCount === 1 ? "open item" : `${openCount} open items`}?
            </span>
            <select
              value={handOverTo}
              disabled={isRemoving}
              onChange={(event) => setHandOverTo(event.target.value)}
              className="field"
            >
              <option value="">Nobody</option>
              {members
                .filter((one) => one.userId !== member.userId && canTakeWork(one))
                .map(({ userId, user }) => (
                  <option key={userId} value={userId}>
                    {user.displayName || user.email}
                  </option>
                ))}
            </select>
          </label>
        )}
        {error && (
          <p role="alert" className={`${ALERT} mt-4`}>
            {error}
          </p>
        )}
        <div className="mt-6 flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={isRemoving} className={BUTTON_SECONDARY}>
            Cancel
          </button>
          <button type="submit" disabled={isRemoving || openCount === null} className={BUTTON_DANGER}>
            {isRemoving ? "Removing…" : "Remove"}
          </button>
        </div>
      </form>
    </Dialog>
  );
};
