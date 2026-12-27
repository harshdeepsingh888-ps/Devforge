import React, { useCallback, useEffect, useState } from "react";
import { Maximize2, Minimize2, MoreHorizontal, Plus, Trash2, X } from "lucide-react";

import { api } from "../../api/api";
import { heatOf, nextStates } from "../../services/board";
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
import { ItemKey, TypeMark } from "../ui/WorkItemMarks";
import { ALERT, BUTTON_ICON } from "../ui/controls";
import { ItemActivity } from "./ItemActivity";
import { ItemProperties } from "./ItemProperties";
import { ItemThreadCard } from "./ItemThreadCard";
import { StateTrack } from "./StateTrack";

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
  /** Answers with what went wrong, or null when the item moved. */
  onMove: (item: WorkItem, target: WorkflowState) => Promise<string | null>;
  onDeleteRequest: (item: WorkItem) => void;
  onSelectItem: (item: WorkItem) => void;
  onAddChild: (parent: WorkItem) => void;
}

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
  onMove,
  onDeleteRequest,
  onSelectItem,
  onAddChild,
}) => {
  const [title, setTitle] = useState(item.title);
  const [description, setDescription] = useState(item.description ?? "");
  const [error, setError] = useState<string | null>(null);

  const role = workspace.membership?.role;
  const canEdit = role !== "VIEWER";
  const states = workflow?.states ?? [];
  const children = allItems.filter(({ parentId }) => parentId === item.id);
  const doneCount = children.filter((child) =>
    states.some((state) => state.id === child.workflowStateId && heatOf(state) === "cool"),
  ).length;
  const canHaveChildren = item.type === "EPIC" || item.type === "FEATURE";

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
    async (updates: UpdateWorkItemInput): Promise<boolean> => {
      setError(null);
      try {
        onItemUpdated(
          await api.updateWorkItem(workspace.id, item.id, updates, project.id),
        );
        return true;
      } catch (err) {
        setError(err instanceof Error ? err.message : "The change was not saved.");
        return false;
      }
    },
    [workspace.id, project.id, item.id, onItemUpdated],
  );

  const saveTitle = async (): Promise<void> => {
    const next = title.replace(/\s+/g, " ").trim();
    if (!next || next === item.title) {
      setTitle(item.title);
    } else if (!(await save({ title: next }))) {
      setTitle(item.title);
    }
  };

  // Unlike a title, a long text that failed to save stays in the field.
  const saveDescription = async (): Promise<void> => {
    const next = description.trim();
    if (next !== (item.description ?? "")) {
      await save({ description: next || null });
    }
  };

  return (
    <aside
      aria-label={item.title}
      className={`item-view fixed inset-0 z-30 flex flex-col bg-page md:left-[232px] lg:static lg:border-l lg:border-line ${
        isWide ? "lg:min-w-0 lg:flex-1" : "lg:w-[440px] lg:shrink-0 xl:w-[480px]"
      }`}
    >
      <div className="flex h-12 shrink-0 items-center gap-3 border-b border-line pl-5 pr-2 md:h-14">
        <TypeMark type={item.type} className="text-[13px]" />
        <ItemKey itemKey={item.key} className="text-[13px]" />
        <div className="ml-auto flex items-center">
          {canEdit && (
            <Menu
              label="More actions"
              align="end"
              trigger={<MoreHorizontal className="h-4 w-4" aria-hidden="true" />}
              className={BUTTON_ICON}
            >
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
            className={`${BUTTON_ICON} hidden lg:inline-flex`}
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

      <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-10 pt-4">
        <div className="mx-auto max-w-[1040px]">
          <h2>
            <GrowingText
              aria-label="Title"
              value={title}
              maxLength={255}
              disabled={!canEdit}
              onChange={(event) => setTitle(event.target.value)}
              onBlur={() => void saveTitle()}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  event.currentTarget.blur();
                }
              }}
              className="field-quiet -mx-2 px-2 py-1 font-display text-[22px] leading-tight"
            />
          </h2>

          {error && (
            <p role="alert" className={`${ALERT} mt-3`}>
              {error}
            </p>
          )}

          <div className="mb-6 mt-4">
            <StateTrack
              states={states}
              currentId={item.workflowStateId}
              targets={canEdit ? nextStates(item, workflow) : []}
              onMove={(target) => void onMove(item, target).then(setError)}
            />
          </div>

          <div className="item-columns">
            <div className="item-properties mb-7">
              <ItemProperties
                workspaceId={workspace.id}
                item={item}
                allItems={allItems}
                canEdit={canEdit}
                canCreateTeam={role === "OWNER" || role === "ADMIN"}
                onSave={save}
                onOpenItem={onSelectItem}
              />
            </div>

            <div className="min-w-0 space-y-8">
              {(canEdit || description) && (
                <GrowingText
                  aria-label="Description"
                  placeholder="Add a description"
                  value={description}
                  disabled={!canEdit}
                  onChange={(event) => setDescription(event.target.value)}
                  onBlur={() => void saveDescription()}
                  className="field-quiet -mx-2 min-h-10 px-2 py-1.5 leading-relaxed"
                />
              )}

              <Section title="Decisions and code">
                <ItemThreadCard workspaceId={workspace.id} workItemId={item.id} />
              </Section>

              {(canHaveChildren || children.length > 0) && (
                <Section
                  title="Items in this"
                  note={children.length > 0 ? `${doneCount} of ${children.length} done` : ""}
                  action={
                    canEdit && (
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
                              {state && <StateMark state={state} states={states} />}
                              <span className="min-w-0 flex-1 break-words">{child.title}</span>
                              <span className="shrink-0 text-[13px] text-ink-muted">
                                {state?.name}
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
                  canEdit={canEdit}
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
