import React, { useEffect, useState } from "react";

import { api } from "../../api/api";
import { usePeople } from "../../context/PeopleContext";
import {
  describeHistoryAction,
  formatWhen,
  mergeActivity,
  personLabel,
} from "../../services/activity-labels";
import type {
  Comment,
  WorkItem,
  WorkItemHistory,
  WorkflowState,
} from "../../types/api.types";
import { Avatar } from "../ui/Avatar";
import { GrowingText } from "../ui/GrowingText";
import { ALERT, BUTTON_SECONDARY } from "../ui/controls";

interface ItemActivityProps {
  workspaceId: string;
  item: WorkItem;
  states: readonly WorkflowState[];
  currentUserId: string | undefined;
  canEdit: boolean;
}

/** Comments and changes in one list, newest first, with the comment box on top. */
export const ItemActivity: React.FC<ItemActivityProps> = ({
  workspaceId,
  item,
  states,
  currentUserId,
  canEdit,
}) => {
  const { members } = usePeople();
  const [comments, setComments] = useState<Comment[] | null>(null);
  const [history, setHistory] = useState<WorkItemHistory[]>([]);
  const [draft, setDraft] = useState("");
  const [isPosting, setIsPosting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let isCurrent = true;

    api.getComments(workspaceId, item.id).then(
      (loaded) => isCurrent && setComments(loaded),
      () => {
        if (isCurrent) {
          setComments([]);
          setError("Comments could not be loaded.");
        }
      },
    );

    return () => {
      isCurrent = false;
    };
  }, [workspaceId, item.id]);

  // Again after every change, which is what adds a line here.
  useEffect(() => {
    let isCurrent = true;

    api.getWorkItemHistory(workspaceId, item.id).then(
      (loaded) => isCurrent && setHistory(loaded),
      (err: unknown) => console.error("Failed to load history:", err),
    );

    return () => {
      isCurrent = false;
    };
  }, [workspaceId, item.id, item.updatedAt]);

  const post = async (): Promise<void> => {
    const content = draft.trim();
    if (!content || isPosting) return;

    setIsPosting(true);
    setError(null);
    try {
      const created = await api.addComment(workspaceId, item.id, content);
      setComments((current) => [...(current ?? []), created]);
      setDraft("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "The comment was not posted.");
    } finally {
      setIsPosting(false);
    }
  };

  return (
    <>
      {canEdit && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void post();
          }}
          className="mb-5"
        >
          <GrowingText
            aria-label="Write a comment"
            placeholder="Write a comment"
            value={draft}
            disabled={isPosting}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                event.preventDefault();
                void post();
              }
            }}
            className="field min-h-10"
          />
          {draft.trim() && (
            <div className="mt-2 flex items-center justify-end gap-3">
              <span className="hidden text-[13px] text-ink-muted md:inline">
                Ctrl + Enter
              </span>
              <button type="submit" disabled={isPosting} className={`${BUTTON_SECONDARY} md:h-8`}>
                {isPosting ? "Posting…" : "Comment"}
              </button>
            </div>
          )}
        </form>
      )}

      {error && (
        <p role="alert" className={`${ALERT} mb-4`}>
          {error}
        </p>
      )}
      {!comments && <p className="text-ink-muted">Loading activity…</p>}

      <ul className="space-y-4">
        {comments &&
          mergeActivity(comments, history).map((entry) => {
            if (entry.kind === "comment") {
              const { comment } = entry;
              return (
                <li key={comment.id} className="flex gap-3">
                  <Avatar
                    name={comment.author?.displayName}
                    tone={comment.authorUserId}
                    className="mt-0.5"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-baseline gap-x-2">
                      <span className="font-semibold">
                        {personLabel({
                          person: comment.author,
                          userId: comment.authorUserId,
                          currentUserId,
                        })}
                      </span>
                      <span className="text-[13px] text-ink-muted">
                        {formatWhen(comment.createdAt)}
                      </span>
                    </p>
                    <p className="max-w-[68ch] whitespace-pre-wrap break-words">
                      {comment.content}
                    </p>
                  </div>
                </li>
              );
            }

            const { change } = entry;
            return (
              <li key={change.id} className="pl-9 text-[13px] text-ink-muted">
                {personLabel({
                  person: change.actor,
                  userId: change.actorUserId,
                  currentUserId,
                })}{" "}
                {describeHistoryAction(change, { currentUserId, states, members })},{" "}
                {formatWhen(change.createdAt)}
              </li>
            );
          })}
      </ul>
    </>
  );
};
