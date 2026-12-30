import React, { useState } from "react";

import { api } from "../../api/api";
import { byNewestIdea } from "../../services/board";
import { daysAgo } from "../../services/standing";
import { TITLE_MAX_LENGTH } from "../../services/text-limits";
import type { WorkItem, WorkflowState } from "../../types/api.types";
import { TooLong } from "../ui/TooLong";
import { ItemKey, TypeMark } from "../ui/WorkItemMarks";
import { ALERT, BUTTON_PRIMARY, BUTTON_SECONDARY } from "../ui/controls";
import type { ItemActions } from "./Board";
import { ItemLink } from "./ItemLink";

interface IdeaListProps extends Pick<ItemActions, "hrefOf" | "onOpen"> {
  workspaceId: string;
  projectId: string;
  ideas: WorkItem[];
  allItems: WorkItem[];
  selectedItemId: string | null;
  canEdit: boolean;
  /** Search or filters hide every idea there is. */
  isFilteredOut: boolean;
  states: readonly WorkflowState[];
  onAdded: (idea: WorkItem) => void;
  onDecided: (item: WorkItem) => void;
}

const messageOf = (err: unknown): string =>
  err instanceof Error ? err.message : "This did not work.";

/** What could be done one day. Kept apart, so that the board shows only real work. */
export const IdeaList: React.FC<IdeaListProps> = ({
  workspaceId,
  projectId,
  ideas,
  allItems,
  selectedItemId,
  canEdit,
  isFilteredOut,
  states,
  hrefOf,
  onOpen,
  onAdded,
  onDecided,
}) => {
  const [title, setTitle] = useState("");
  const [isAdding, setIsAdding] = useState(false);
  const [decidingId, setDecidingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const titles = new Map(allItems.map(({ id, title: text }) => [id, text]));

  const isTooLong = title.trim().length > TITLE_MAX_LENGTH;
  const handleAdd = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (!title.trim() || isTooLong || isAdding) return;

    setIsAdding(true);
    setError(null);
    setMessage("");
    try {
      onAdded(await api.createIdea(workspaceId, projectId, title.trim()));
      setTitle("");
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setIsAdding(false);
    }
  };

  const handleDecide = async (idea: WorkItem): Promise<void> => {
    setDecidingId(idea.id);
    setError(null);
    try {
      onDecided(await api.updateWorkItem(workspaceId, idea.id, { isIdea: false }, projectId));
      const state = states.find(({ id }) => id === idea.workflowStateId);
      setMessage(
        `${idea.key ?? idea.title} is on the board now${state ? `, in ${state.name}` : ""}.`,
      );
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setDecidingId(null);
    }
  };

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-8 pt-2 md:px-6">
      <div className="max-w-[760px]">
        {canEdit && (
          <form onSubmit={(event) => void handleAdd(event)} className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <label>
                <span className="sr-only">New idea</span>
                <input
                  type="text"
                  value={title}
                  // Not disabled while it saves: that would take the focus away
                  // from someone who writes down one idea after the other.
                  readOnly={isAdding}
                  onChange={(event) => setTitle(event.target.value)}
                  placeholder="What could be worth doing?"
                  className="field h-10 py-0 md:h-9"
                />
              </label>
              <TooLong text={title.trim()} limit={TITLE_MAX_LENGTH} />
            </div>
            <button
              type="submit"
              disabled={isAdding || !title.trim() || isTooLong}
              className={BUTTON_PRIMARY}
            >
              Add idea
            </button>
          </form>
        )}
        {error && (
          <p role="alert" className={`${ALERT} mt-3`}>
            {error}
          </p>
        )}
        <p role="status" className={message ? "mt-3 text-[13px] text-ink-secondary" : "sr-only"}>
          {message}
        </p>

        {ideas.length === 0 ? (
          <p className="mt-6 max-w-[60ch] text-ink-secondary">
            {isFilteredOut
              ? "No idea matches."
              : "No ideas yet. An idea stays off the board and out of the count until someone decides to do it."}
          </p>
        ) : (
          <ul className="mt-4 divide-y divide-line border-y border-line">
            {byNewestIdea(ideas).map((idea) => {
              const parent = idea.parentId ? titles.get(idea.parentId) : undefined;
              return (
                <li
                  key={idea.id}
                  className={`relative flex flex-wrap items-center gap-x-4 gap-y-3 px-2 py-3.5 transition-colors sm:flex-nowrap ${
                    idea.id === selectedItemId ? "bg-subtle" : "hover:bg-hover"
                  }`}
                >
                  <div className="min-w-0 flex-1 basis-full sm:basis-0">
                    <ItemLink
                      item={idea}
                      href={hrefOf(idea)}
                      onOpen={onOpen}
                      className="font-medium [overflow-wrap:anywhere]"
                    />
                    {idea.description && (
                      <p className="mt-0.5 line-clamp-2 text-[13px] text-ink-secondary [overflow-wrap:anywhere]">
                        {idea.description}
                      </p>
                    )}
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-muted">
                      <TypeMark type={idea.type} />
                      <ItemKey itemKey={idea.key} className="relative" />
                      <span>Since {daysAgo(idea.ideaSince)}</span>
                      {parent && <span className="min-w-0 truncate">Part of {parent}</span>}
                    </div>
                  </div>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => void handleDecide(idea)}
                      disabled={decidingId !== null}
                      aria-label={`Make “${idea.title}” real work`}
                      className={`${BUTTON_SECONDARY} relative`}
                    >
                      Make it real work
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
};
