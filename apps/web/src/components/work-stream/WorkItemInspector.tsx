import React, { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, Ban, Lightbulb, ListStart, Maximize2, Minimize2, MoreHorizontal, Plus, Trash2, X } from "lucide-react";

import { api } from "../../api/api";
import { useEditedText } from "../../hooks/useEditedText";
import { ApiError } from "../../services/api-client";
import { canDrop, finishedInside, heatOf, isIdea, nextStates } from "../../services/board";
import type { StoredText } from "../../services/edited-text";
import { TITLE_MAX_LENGTH, tooLongMessage } from "../../services/text-limits";
import type {
  Project,
  UpdateWorkItemInput,
  WorkItem,
  WorkflowDetails,
  WorkflowState,
  Workspace,
} from "../../types/api.types";
import { GrowingText } from "../ui/GrowingText";
import { Menu, MenuItem } from "../ui/Menu";
import { StateMark } from "../ui/StateMark";
import { TooLong } from "../ui/TooLong";
import { ItemKey, NextMark, TypeMark } from "../ui/WorkItemMarks";
import { ALERT, BUTTON_ICON, BUTTON_SECONDARY } from "../ui/controls";
import { DescriptionField } from "./DescriptionField";
import { ItemActivity } from "./ItemActivity";
import { ItemProperties } from "./ItemProperties";
import { ItemThreadCard } from "./ItemThreadCard";
import { StateTrack } from "./StateTrack";
import { UnsavedText } from "./UnsavedText";

interface WorkItemInspectorProps {
  item: WorkItem;
  workspace: Workspace;
  project: Project;
  workflow: WorkflowDetails | null;
  allItems: WorkItem[];
  /** Takes the whole main area instead of standing beside the board. */
  isWide: boolean;
  onToggleWide: () => void;
  onClose: () => void;
  onItemUpdated: (updatedItem: WorkItem) => void;
  /** A text could not be saved after the item was closed. It is kept for next time. */
  onTextNotSaved: (item: WorkItem, reason: string) => void;
  /** Answers with what went wrong, or null when the item moved. */
  onMove: (item: WorkItem, target: WorkflowState) => Promise<string | null>;
  onDeleteRequest: (item: WorkItem) => void;
  onDropRequest: (item: WorkItem) => void;
  /** Left out where there is no other project. */
  onProjectRequest?: ((item: WorkItem) => void) | undefined;
  onSelectItem: (item: WorkItem) => void;
  /** Left out where nothing can be added. */
  onAddChild?: ((parent: WorkItem) => void) | undefined;
}

const storedTitle = ({ title }: WorkItem): StoredText => ({ text: title, version: title });

const storedDescription = ({ description, descriptionVersion }: WorkItem): StoredText => ({
  text: description ?? "",
  version: descriptionVersion ?? "",
});

export const WorkItemInspector: React.FC<WorkItemInspectorProps> = ({
  item,
  workspace,
  project,
  workflow,
  allItems,
  isWide,
  onToggleWide,
  onClose,
  onItemUpdated,
  onTextNotSaved,
  onMove,
  onDeleteRequest,
  onDropRequest,
  onProjectRequest,
  onSelectItem,
  onAddChild,
}) => {
  const [error, setError] = useState<string | null>(null);
  const [isFinishing, setIsFinishing] = useState(false);
  const isOpen = useRef(true);
  useEffect(() => {
    isOpen.current = true;
    return () => {
      isOpen.current = false;
    };
  }, []);

  // The board can be older than what somebody did meanwhile.
  const updateRef = useRef(onItemUpdated);
  updateRef.current = onItemUpdated;
  const shownAt = useRef(item.updatedAt);
  shownAt.current = item.updatedAt;
  useEffect(() => {
    let isCurrent = true;
    api.getWorkItem(workspace.id, item.id).then(
      (stored) => {
        // Not over a change made here while this was on its way.
        if (isCurrent && (stored.updatedAt ?? "") > (shownAt.current ?? "")) updateRef.current(stored);
      },
      (err: unknown) => console.error("Failed to refresh the item:", err),
    );
    return () => {
      isCurrent = false;
    };
  }, [workspace.id, item.id]);

  const role = workspace.membership?.role;
  const canEdit = role !== "VIEWER";
  const states = workflow?.states ?? [];
  const children = allItems.filter(({ parentId }) => parentId === item.id);
  const workInside = children.filter((child) => !isIdea(child));
  const doneCount = workInside.filter((child) =>
    states.some((state) => state.id === child.workflowStateId && heatOf(state) === "cool"),
  ).length;
  const doneState = states.find((state) => heatOf(state) === "cool");
  const isFinishedInside = finishedInside(allItems, states).has(item.id);
  const isUnfinished =
    !isIdea(item) &&
    states.some(
      (state) => state.id === item.workflowStateId && ["cold", "hot"].includes(heatOf(state)),
    );
  const canHaveChildren = !isIdea(item) && (item.type === "EPIC" || item.type === "FEATURE");
  // The server refuses the rest, so this only leaves out what cannot work.
  const canBecomeIdea =
    !isIdea(item) &&
    children.length === 0 &&
    states.some((state) => state.id === item.workflowStateId && heatOf(state) === "cold");

  const canBeNext =
    !isIdea(item) &&
    workInside.length === 0 &&
    states.some((state) => state.id === item.workflowStateId && heatOf(state) === "cold");

  // The menus, dialogs and fields inside keep Escape to themselves.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape" && !document.querySelector("dialog[open]")) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const save = useCallback(
    async (updates: UpdateWorkItemInput): Promise<WorkItem | null> => {
      setError(null);
      try {
        const sent =
          updates.assigneeUserId === undefined
            ? updates
            : { ...updates, seen: { ...updates.seen, assigneeUserId: item.assigneeUserId ?? null } };
        const updated = await api.updateWorkItem(workspace.id, item.id, sent, project.id);
        onItemUpdated(updated);
        return updated;
      } catch (err) {
        const reason = err instanceof Error ? err.message : "The change was not saved.";
        if (updates.seen && !isOpen.current) onTextNotSaved(item, reason);

        // The newer text comes along, and the field then asks what to do.
        if (err instanceof ApiError && err.errorType === "TEXT_CHANGED" && err.data) {
          onItemUpdated(err.data as WorkItem);
        } else {
          // Shown with who has it now, so that they can choose again.
          if (err instanceof ApiError && err.errorType === "ASSIGNEE_CHANGED" && err.data) {
            onItemUpdated(err.data as WorkItem);
          }
          setError(reason);
        }
        return null;
      }
    },
    [workspace.id, project.id, item, onItemUpdated, onTextNotSaved],
  );

  // The way there may have several steps, which the server takes one by one.
  const finish = async (targetStateId: string): Promise<void> => {
    setError(null);
    setIsFinishing(true);
    try {
      const { changed, refused } = await api.changeWorkItems(workspace.id, project.id, [item.id], {
        targetStateId,
      });
      changed.forEach(onItemUpdated);
      if (refused[0]) setError(refused[0].reason);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The item was not moved.");
    } finally {
      setIsFinishing(false);
    }
  };

  const changeBlocker = async (blockerId: string, isBlocked: boolean): Promise<void> => {
    setError(null);
    try {
      onItemUpdated(await api.changeBlocker(workspace.id, item.id, blockerId, isBlocked));
    } catch (err) {
      setError(err instanceof Error ? err.message : "The change was not saved.");
    }
  };

  const title = useEditedText({
    stored: storedTitle(item),
    draftKey: `devforge_item_title:${item.id}`,
    clean: (text) => text.replace(/\s+/g, " ").trim() || null,
    save: async (text, { version }) => {
      // Stays in the field, and here until the item is opened again.
      const reason = tooLongMessage(text, TITLE_MAX_LENGTH);
      if (reason) {
        if (!isOpen.current) onTextNotSaved(item, reason);
        return null;
      }
      const updated = await save({ title: text, seen: { title: version } });
      return updated && storedTitle(updated);
    },
  });
  const description = useEditedText({
    stored: storedDescription(item),
    draftKey: `devforge_item_description:${item.id}`,
    clean: (text) => text.trim(),
    save: async (text, { version }) => {
      const updated = await save({
        description: text || null,
        seen: { descriptionVersion: version },
      });
      return updated && storedDescription(updated);
    },
  });

  return (
    <aside
      aria-label={item.title}
      className={`item-view fixed inset-0 z-30 flex flex-col bg-page md:left-[232px] xl:static xl:border-l xl:border-line ${
        isWide ? "xl:min-w-0 xl:flex-1" : "xl:w-[480px] xl:shrink-0"
      }`}
    >
      <div className="flex h-12 shrink-0 items-center gap-3 border-b border-line pl-5 pr-2 md:h-14">
        <TypeMark type={item.type} className="text-[13px]" />
        <ItemKey itemKey={item.key} className="text-[13px]" />
        <NextMark isNext={Boolean(item.nextSince)} />
        <div className="ml-auto flex items-center">
          {canEdit && (
            <Menu
              label="More actions"
              align="end"
              trigger={<MoreHorizontal className="h-4 w-4" aria-hidden="true" />}
              className={BUTTON_ICON}
            >
              {(canBeNext || item.nextSince) && (
                <MenuItem icon={ListStart} onSelect={() => void save({ isNext: !item.nextSince })}>
                  {item.nextSince ? "Not next any more" : "Do next"}
                </MenuItem>
              )}
              {canBecomeIdea && (
                <MenuItem icon={Lightbulb} onSelect={() => void save({ isIdea: true })}>
                  Put with the ideas
                </MenuItem>
              )}
              {onProjectRequest && (
                <MenuItem icon={ArrowRight} onSelect={() => onProjectRequest(item)}>
                  Move to another project…
                </MenuItem>
              )}
              {canDrop(item, states) && (
                <MenuItem icon={Ban} onSelect={() => onDropRequest(item)}>
                  Won't do…
                </MenuItem>
              )}
              <MenuItem icon={Trash2} tone="danger" onSelect={() => onDeleteRequest(item)}>
                Delete…
              </MenuItem>
            </Menu>
          )}
          <button
            type="button"
            onClick={onToggleWide}
            aria-label={isWide ? "Show beside the board" : "Show in full width"}
            title={isWide ? "Show beside the board" : "Show in full width"}
            className={`${BUTTON_ICON} hidden xl:inline-flex`}
          >
            {isWide ? (
              <Minimize2 className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Maximize2 className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            title="Close (Esc)"
            className={BUTTON_ICON}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* "relative" keeps text for screen readers in here; it would make the page itself longer. */}
      <div className="relative min-h-0 flex-1 overflow-y-auto px-5 pb-10 pt-4">
        <div className="mx-auto max-w-[1040px]">
          <h2>
            <GrowingText
              aria-label="Title"
              value={title.text}
              disabled={!canEdit}
              onChange={(event) => title.change(event.target.value)}
              onBlur={title.saveIfCurrent}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  event.currentTarget.blur();
                }
              }}
              className="field-quiet -mx-2 px-2 py-1 font-display text-[22px] leading-tight"
            />
          </h2>
          <TooLong text={title.text.trim()} limit={TITLE_MAX_LENGTH} />
          <UnsavedText field="title" edited={title} />

          {error && (
            <p role="alert" className={`${ALERT} mt-3`}>
              {error}
            </p>
          )}

          <div className="mb-6 mt-4">
            {isIdea(item) ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-surface px-3 py-2.5">
                <p className="text-ink-secondary">An idea. It is not on the board and not counted.</p>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => void save({ isIdea: false })}
                    className={BUTTON_SECONDARY}
                  >
                    Make it real work
                  </button>
                )}
              </div>
            ) : (
              <StateTrack
                states={states}
                currentId={item.workflowStateId}
                targets={canEdit ? nextStates(item, workflow) : []}
                onMove={(target) => void onMove(item, target).then(setError)}
              />
            )}
            {isFinishedInside && doneState && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-md bg-surface px-3 py-2.5">
                <p className="text-ink-secondary">Everything in this is done.</p>
                {canEdit && (
                  <button
                    type="button"
                    disabled={isFinishing}
                    onClick={() => void finish(doneState.id)}
                    className={BUTTON_SECONDARY}
                  >
                    Move to {doneState.name}
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="item-columns">
            <div className="item-properties mb-7">
              <ItemProperties
                workspaceId={workspace.id}
                item={item}
                allItems={allItems}
                states={states}
                canEdit={canEdit}
                canCreateTeam={role === "OWNER" || role === "ADMIN"}
                isOpen={isUnfinished}
                onSave={async (updates) => (await save(updates)) !== null}
                onChangeBlocker={changeBlocker}
                onOpenItem={onSelectItem}
              />
            </div>

            <div className="min-w-0 space-y-8">
              {(canEdit || description.text) && (
                <div>
                  <DescriptionField
                    text={description.text}
                    canEdit={canEdit}
                    onChange={description.change}
                    onSave={description.saveIfCurrent}
                  />
                  <UnsavedText field="description" edited={description} />
                </div>
              )}

              <Section title="Decisions and code">
                <ItemThreadCard workspaceId={workspace.id} workItemId={item.id} />
              </Section>

              {(canHaveChildren || children.length > 0) && (
                <Section
                  title="Items in this"
                  note={workInside.length > 0 ? `${doneCount} of ${workInside.length} done` : ""}
                  action={
                    canEdit &&
                    onAddChild &&
                    canHaveChildren && (
                      <button
                        type="button"
                        onClick={() => onAddChild(item)}
                        aria-label="Add an item in this"
                        title="Add an item in this"
                        className={BUTTON_ICON}
                      >
                        <Plus className="h-4 w-4" aria-hidden="true" />
                      </button>
                    )
                  }
                >
                  {children.length === 0 ? (
                    <p className="text-ink-muted">Nothing in it yet.</p>
                  ) : (
                    <ul className="-mx-2">
                      {children.map((child) => {
                        const state = states.find(({ id }) => id === child.workflowStateId);
                        return (
                          <li key={child.id}>
                            <button
                              type="button"
                              onClick={() => onSelectItem(child)}
                              className="flex min-h-10 w-full items-center gap-3 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-hover md:min-h-9"
                            >
                              {state && !isIdea(child) && (
                                <StateMark state={state} states={states} />
                              )}
                              <span className="min-w-0 flex-1 break-words">{child.title}</span>
                              <span className="shrink-0 text-[13px] text-ink-muted">
                                {isIdea(child) ? "Idea" : state?.name}
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </Section>
              )}

              <Section title="Activity">
                <ItemActivity
                  workspaceId={workspace.id}
                  item={item}
                  states={states}
                  currentUserId={workspace.membership?.userId}
                  role={role}
                />
              </Section>
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
};

const Section: React.FC<{
  title: string;
  note?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}> = ({ title, note, action, children }) => (
  <section>
    <div className="mb-3 flex min-h-8 items-center gap-3 border-b border-line pb-1">
      <h3 className="font-semibold">{title}</h3>
      {note && <span className="text-[13px] text-ink-muted">{note}</span>}
      <span className="-mr-2 ml-auto">{action}</span>
    </div>
    {children}
  </section>
);
