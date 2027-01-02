import React, { useEffect, useRef, useState } from "react";

import { api } from "../../api/api";
import { usePeople } from "../../context/PeopleContext";
import { useWaiting } from "../../context/WaitingContext";
import { useReturns } from "../../hooks/useReturns";
import {
  commitLabel,
  describeHistoryAction,
  formatWhen,
  mergeActivity,
  personLabel,
  readDetails,
  throughAssistant,
  replacedDescription,
} from "../../services/activity-labels";
import { loadDraft, storeDraft } from "../../services/draft-storage";
import { COMMENT_MAX_LENGTH, commentAnchor, withPosted } from "../../services/comments";
import type {
  Comment,
  WorkItem,
  WorkItemHistory,
  WorkflowState,
  WorkspaceRole,
} from "../../types/api.types";
import { GrowingText } from "../ui/GrowingText";
import { TooLong } from "../ui/TooLong";
import { ALERT, BUTTON_SECONDARY } from "../ui/controls";
import { CommentEntry } from "./CommentEntry";

interface ItemActivityProps {
  workspaceId: string;
  item: WorkItem;
  states: readonly WorkflowState[];
  currentUserId: string | undefined;
  role: WorkspaceRole | undefined;
}

/** Comments and changes in one list, newest first, with the comment box on top. */
export const ItemActivity: React.FC<ItemActivityProps> = ({
  workspaceId,
  item,
  states,
  currentUserId,
  role,
}) => {
  const { members } = usePeople();
  const [comments, setComments] = useState<Comment[] | null>(null);
  const [history, setHistory] = useState<WorkItemHistory[]>([]);
  const draftKey = `devforge_comment_${currentUserId}_${item.id}`;
  const [draft, setDraft] = useState(() => loadDraft(draftKey) ?? "");
  const [needsAnswer, setNeedsAnswer] = useState(false);
  const [isPosting, setIsPosting] = useState(false);
  const { reload: reloadWaiting } = useWaiting();
  const [error, setError] = useState<string | null>(null);
  const returns = useReturns();
  const isShown = useRef(false);

  // Another screen is one key away, which must not lose what was being written.
  useEffect(() => {
    storeDraft(draftKey, draft.trim() ? draft : null);
  }, [draftKey, draft]);

  useEffect(() => {
    let isCurrent = true;

    api.getComments(workspaceId, item.id).then(
      (loaded) => {
        if (!isCurrent) return;
        isShown.current = true;
        setComments(loaded);
      },
      () => {
        if (isCurrent && !isShown.current) {
          setComments([]);
          setError("Comments could not be loaded.");
        }
      },
    );

    return () => {
      isCurrent = false;
    };
    // Deciding against an item leaves the reason as a comment.
  }, [workspaceId, item.id, returns, item.workflowStateId]);

  // A link to one comment, as on the Overview, leads to it and not to the top of the item.
  const isLoaded = comments !== null;
  useEffect(() => {
    const { hash } = window.location;
    if (!isLoaded || !hash.startsWith(commentAnchor(""))) return;
    document.getElementById(hash.slice(1))?.scrollIntoView({ block: "center" });
  }, [isLoaded]);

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
  }, [workspaceId, item.id, item.updatedAt, returns]);

  const isTooLong = draft.trim().length > COMMENT_MAX_LENGTH;
  const post = async (): Promise<void> => {
    const content = draft.trim();
    if (!content || isTooLong || isPosting) return;

    setIsPosting(true);
    setError(null);
    try {
      const created = await api.addComment(workspaceId, item.id, content, needsAnswer);
      setComments((current) => withPosted(current ?? [], created));
      setDraft("");
      setNeedsAnswer(false);
      reloadWaiting();
      // Also when the item was closed while it was being posted.
      storeDraft(draftKey, null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The comment was not posted.");
    } finally {
      setIsPosting(false);
    }
  };

  return (
    <>
      {role !== "VIEWER" && (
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
          <TooLong text={draft.trim()} limit={COMMENT_MAX_LENGTH} />
          {draft.trim() && (
            <div className="mt-2 flex flex-wrap items-center justify-end gap-3">
              <label className="mr-auto flex min-h-8 items-center gap-2 text-[13px] text-ink-secondary">
                <input
                  type="checkbox"
                  checked={needsAnswer}
                  disabled={isPosting}
                  onChange={(event) => setNeedsAnswer(event.target.checked)}
                  className="h-4 w-4 accent-accent"
                />
                Needs an answer
              </label>
              <span className="hidden text-[13px] text-ink-muted md:inline">
                Ctrl + Enter
              </span>
              <button
                type="submit"
                disabled={isPosting || isTooLong}
                className={`${BUTTON_SECONDARY} md:h-8`}>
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
          mergeActivity(comments, history, item.description).map((entry) => {
            if (entry.kind === "comment") {
              const { comment } = entry;
              return (
                <CommentEntry
                  key={comment.id}
                  workspaceId={workspaceId}
                  comment={comment}
                  currentUserId={currentUserId}
                  role={role}
                  onChanged={(changed) => {
                    setComments((current) =>
                      (current ?? []).map((one) => (one.id === changed.id ? changed : one)),
                    );
                    if (comment.needsAnswer) reloadWaiting();
                  }}
                  onDeleted={() => {
                    setComments((current) =>
                      (current ?? []).filter((one) => one.id !== comment.id),
                    );
                    if (comment.needsAnswer) reloadWaiting();
                  }}
                />
              );
            }

            const { change, isTicking } = entry;
            const replaced = isTicking ? null : replacedDescription(change);
            return (
              <li key={change.id} className="pl-9 text-[13px] text-ink-muted [overflow-wrap:anywhere]">
                {commitLabel(change) ??
                  personLabel({
                    person: change.actor,
                    userId: change.actorUserId,
                    currentUserId,
                  })}{" "}
                {isTicking
                  ? "updated the checklist"
                  : describeHistoryAction(change, { currentUserId, states, members })}
                {throughAssistant(readDetails(change))},{" "}
                {formatWhen(change.createdAt)}
                {replaced && (
                  <details className="mt-1">
                    <summary className="w-fit cursor-pointer rounded py-1 text-ink-secondary hover:text-ink">
                      Show the text before
                    </summary>
                    <p className="mt-1 whitespace-pre-wrap border-l-2 border-line pl-3 text-ink-secondary">
                      {replaced}
                    </p>
                  </details>
                )}
              </li>
            );
          })}
      </ul>
    </>
  );
};
