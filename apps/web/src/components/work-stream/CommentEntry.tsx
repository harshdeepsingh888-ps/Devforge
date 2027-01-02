import React, { useState } from "react";
import { MoreHorizontal, Pencil, Trash2 } from "lucide-react";

import { api } from "../../api/api";
import { formatWhen, personLabel, throughAssistant } from "../../services/activity-labels";
import { ApiError } from "../../services/api-client";
import {
  COMMENT_MAX_LENGTH,
  commentAnchor,
  commentRights,
  isEdited,
} from "../../services/comments";
import type { Comment, WorkspaceRole } from "../../types/api.types";
import { Avatar } from "../ui/Avatar";
import { Dialog } from "../ui/Dialog";
import { FormattedText } from "../ui/FormattedText";
import { GrowingText } from "../ui/GrowingText";
import { TooLong } from "../ui/TooLong";
import { Menu, MenuItem } from "../ui/Menu";
import { ALERT, BUTTON_DANGER, BUTTON_ICON, BUTTON_QUIET, BUTTON_SECONDARY } from "../ui/controls";

interface CommentEntryProps {
  workspaceId: string;
  comment: Comment;
  currentUserId: string | undefined;
  role: WorkspaceRole | undefined;
  onChanged: (comment: Comment) => void;
  onDeleted: () => void;
}

/** One comment, which its author can change where it stands. */
export const CommentEntry: React.FC<CommentEntryProps> = ({
  workspaceId,
  comment,
  currentUserId,
  role,
  onChanged,
  onDeleted,
}) => {
  /** The text being edited; null while it is only read. */
  const [draft, setDraft] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const rights = commentRights(comment, currentUserId, role);
  const author = personLabel({
    person: comment.author,
    userId: comment.authorUserId,
    currentUserId,
  });
  const isTooLong = (draft?.trim().length ?? 0) > COMMENT_MAX_LENGTH;
  const isUnchanged = draft === null || draft.trim() === comment.content;

  const stopEditing = (): void => {
    setDraft(null);
    setError(null);
  };

  const save = async (): Promise<void> => {
    if (!draft?.trim() || isTooLong || isBusy) return;
    if (isUnchanged) {
      stopEditing();
      return;
    }

    setIsBusy(true);
    setError(null);
    try {
      onChanged(await api.updateComment(workspaceId, comment.id, draft.trim()));
      setDraft(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The comment was not saved.");
    } finally {
      setIsBusy(false);
    }
  };

  const settle = async (): Promise<void> => {
    setIsBusy(true);
    setError(null);
    try {
      onChanged(await api.settleQuestion(workspaceId, comment.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "The question was not marked.");
    } finally {
      setIsBusy(false);
    }
  };

  const remove = async (): Promise<void> => {
    setIsBusy(true);
    setError(null);
    try {
      await api.deleteComment(workspaceId, comment.id);
      onDeleted();
    } catch (err) {
      // Someone else was faster; the wish is fulfilled.
      if (err instanceof ApiError && err.statusCode === 404) {
        onDeleted();
        return;
      }
      setError(err instanceof Error ? err.message : "The comment was not deleted.");
      setIsBusy(false);
    }
  };

  return (
    <li id={commentAnchor(comment.id).slice(1)} className="flex gap-3">
      <Avatar
        name={comment.author?.displayName}
        tone={comment.authorUserId}
        className="mt-0.5"
      />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-baseline gap-x-2">
          <span className="font-semibold">{author}</span>
          {comment.byAssistant && (
            <span className="text-[13px] text-ink-secondary">{throughAssistant(comment).trim()}</span>
          )}
          <span className="text-[13px] text-ink-muted">
            {formatWhen(comment.createdAt)}
            {isEdited(comment) && ", edited"}
          </span>
        </p>

        {draft === null ? (
          <FormattedText text={comment.content} className="max-w-[68ch]" />
        ) : (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
            className="mt-1.5"
          >
            <GrowingText
              aria-label="Edit your comment"
              autoFocus
              value={draft}
              disabled={isBusy}
              onFocus={({ target }) => target.setSelectionRange(target.value.length, target.value.length)}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                  event.preventDefault();
                  void save();
                }
                if (event.key === "Escape") {
                  // Not the whole panel, and never text that was changed.
                  event.nativeEvent.stopImmediatePropagation();
                  if (isUnchanged) stopEditing();
                }
              }}
              className="field min-h-10"
            />
            <TooLong text={draft.trim()} limit={COMMENT_MAX_LENGTH} />
            <div className="mt-2 flex justify-end gap-2">
              <button type="button" onClick={stopEditing} disabled={isBusy} className={BUTTON_QUIET}>
                Cancel
              </button>
              <button
                type="submit"
                disabled={isBusy || !draft.trim() || isTooLong}
                className={`${BUTTON_SECONDARY} md:h-8`}
              >
                {isBusy ? "Saving…" : "Save"}
              </button>
            </div>
          </form>
        )}

        {comment.needsAnswer && draft === null && (
          <p className="mt-1 flex flex-wrap items-center gap-x-3 text-[13px]">
            <span className="font-semibold text-accent">Waits for an answer</span>
            {role !== undefined && role !== "VIEWER" && (
              <button
                type="button"
                onClick={() => void settle()}
                disabled={isBusy}
                className="min-h-8 text-ink-secondary underline underline-offset-2 hover:text-ink md:min-h-0"
              >
                Mark as answered
              </button>
            )}
          </p>
        )}

        {error && !isDeleting && (
          <p role="alert" className={`${ALERT} mt-2`}>
            {error}
          </p>
        )}
      </div>

      {draft === null && (rights.edit || rights.remove) && (
        <Menu
          label={`Actions for the comment by ${author}`}
          align="end"
          trigger={<MoreHorizontal className="h-4 w-4" aria-hidden="true" />}
          className={`${BUTTON_ICON} -mt-1.5 md:-mt-1`}
        >
          {rights.edit && (
            <MenuItem icon={Pencil} onSelect={() => setDraft(comment.content)}>
              Edit
            </MenuItem>
          )}
          {rights.remove && (
            <MenuItem icon={Trash2} tone="danger" onSelect={() => setIsDeleting(true)}>
              Delete
            </MenuItem>
          )}
        </Menu>
      )}

      {isDeleting && (
        <Dialog
          title="Delete this comment?"
          locked={isBusy}
          onClose={() => {
            setIsDeleting(false);
            setError(null);
          }}
        >
          <p className="text-ink-secondary">
            {author === "You" ? "Your comment" : `The comment by ${author}`} disappears for
            everyone. This cannot be undone.
          </p>
          {error && (
            <p role="alert" className={`${ALERT} mt-4`}>
              {error}
            </p>
          )}
          <div className="mt-6 flex justify-end gap-2">
            <button
              type="button"
              data-first-field
              onClick={() => {
                setIsDeleting(false);
                setError(null);
              }}
              disabled={isBusy}
              className={BUTTON_SECONDARY}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void remove()}
              disabled={isBusy}
              className={BUTTON_DANGER}
            >
              {isBusy ? "Deleting…" : "Delete"}
            </button>
          </div>
        </Dialog>
      )}
    </li>
  );
};
