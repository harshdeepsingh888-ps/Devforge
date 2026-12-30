import React, { useEffect, useState } from "react";

import { api } from "../../api/api";
import { usePeople } from "../../context/PeopleContext";
import { isIdea, parentTypesFor } from "../../services/board";
import { loadDraft, storeDraft } from "../../services/draft-storage";
import { priorityLabel, typeLabel } from "../../services/labels";
import { newItemDraftKey, readItemDraft, writeItemDraft } from "../../services/new-item-draft";
import { TITLE_MAX_LENGTH } from "../../services/text-limits";
import type { WorkItem, WorkItemPriority, WorkItemType, Workspace } from "../../types/api.types";
import { Dialog } from "../ui/Dialog";
import { GrowingText } from "../ui/GrowingText";
import { TooLong } from "../ui/TooLong";
import { ALERT, BUTTON_PRIMARY, BUTTON_SECONDARY, FIELD_LABEL } from "../ui/controls";

const TYPES: WorkItemType[] = ["TASK", "BUG", "FEATURE", "EPIC"];
const PRIORITIES: WorkItemPriority[] = ["LOW", "MEDIUM", "HIGH", "URGENT"];

interface NewItemDialogProps {
  workspace: Workspace;
  projectId: string;
  items: WorkItem[];
  /** The item the new one goes under, when it was opened from there. */
  parent: WorkItem | null;
  onClose: () => void;
  onCreated: (item: WorkItem) => void;
}

export const NewItemDialog: React.FC<NewItemDialogProps> = ({
  workspace,
  projectId,
  items,
  parent,
  onClose,
  onCreated,
}) => {
  const { members } = usePeople();
  const draftKey = newItemDraftKey(workspace, projectId);
  const [draft] = useState(() => readItemDraft(loadDraft(draftKey)));
  const [title, setTitle] = useState(draft?.title ?? "");
  const [description, setDescription] = useState(draft?.description ?? "");
  const [assigneeUserId, setAssigneeUserId] = useState("");
  const [type, setType] = useState<WorkItemType>(
    parent?.type === "EPIC" ? "FEATURE" : "TASK",
  );
  const [parentId, setParentId] = useState(parent?.id ?? "");
  const [priority, setPriority] = useState<WorkItemPriority>("MEDIUM");
  const [isCreating, setIsCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Escape and a click outside close this too, which must not lose a long text.
  useEffect(() => {
    storeDraft(draftKey, writeItemDraft({ title, description }));
  }, [draftKey, title, description]);
  const discard = (): void => {
    storeDraft(draftKey, null);
    onClose();
  };

  const parentsFor = (candidate: WorkItemType): WorkItem[] =>
    items.filter(
      (item) => !isIdea(item) && parentTypesFor(candidate).includes(item.type ?? "TASK"),
    );
  const parents = parentsFor(type);
  const needsParent = type === "FEATURE";

  const chooseType = (next: WorkItemType): void => {
    setType(next);
    const allowed = parentsFor(next);
    if (!allowed.some(({ id }) => id === parentId)) {
      setParentId(next === "FEATURE" ? (allowed[0]?.id ?? "") : "");
    }
  };

  const isTooLong = title.trim().length > TITLE_MAX_LENGTH;
  const canCreate = title.trim() !== "" && !isTooLong && (!needsParent || parentId !== "");
  const create = async (): Promise<void> => {
    if (!canCreate || isCreating) return;

    setIsCreating(true);
    setError(null);
    try {
      const created = await api.createWorkItem(workspace.id, projectId, {
        type,
        title: title.trim(),
        priority,
        ...(description.trim() && { description: description.trim() }),
        ...(assigneeUserId && { assigneeUserId }),
        ...(parentId && { parentId }),
      });
      storeDraft(draftKey, null);
      onCreated(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The item could not be created.");
      setIsCreating(false);
    }
  };

  return (
    <Dialog title="New item" onClose={onClose} locked={isCreating}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void create();
        }}
        className="space-y-5"
      >
        {draft && (
          <p className="text-[13px] text-ink-muted">
            This is the unfinished item you left here. Cancel throws it away.
          </p>
        )}
        <div>
          <label htmlFor="new-item-title" className={FIELD_LABEL}>
            Title
          </label>
          <input
            id="new-item-title"
            type="text"
            required
            data-first-field
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            disabled={isCreating}
            className="field"
          />
          <TooLong text={title.trim()} limit={TITLE_MAX_LENGTH} />
        </div>

        <div>
          <label htmlFor="new-item-description" className={FIELD_LABEL}>
            Description
          </label>
          <GrowingText
            id="new-item-description"
            value={description}
            placeholder="Optional"
            disabled={isCreating}
            onChange={(event) => setDescription(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                event.preventDefault();
                void create();
              }
            }}
            className="field min-h-20"
          />
        </div>

        <Choice
          label="Type"
          options={TYPES}
          value={type}
          labelOf={typeLabel}
          disabled={isCreating}
          onChange={chooseType}
        />

        {type !== "EPIC" && (
          <div>
            <label htmlFor="new-item-parent" className={FIELD_LABEL}>
              {needsParent ? "Epic it belongs to" : "Belongs to"}
            </label>
            <select
              id="new-item-parent"
              value={parentId}
              required={needsParent}
              disabled={isCreating || (needsParent && parents.length === 0)}
              onChange={(event) => setParentId(event.target.value)}
              className="field"
            >
              {!needsParent && <option value="">Nothing, it stands alone</option>}
              {parents.map((candidate) => (
                <option key={candidate.id} value={candidate.id}>
                  {typeLabel(candidate.type)}: {candidate.title}
                </option>
              ))}
            </select>
            {needsParent && parents.length === 0 && (
              <p className="mt-1.5 text-[13px] text-warn">
                A feature belongs to an epic, and this project has none. Create the
                epic first.
              </p>
            )}
          </div>
        )}

        <Choice
          label="Priority"
          options={PRIORITIES}
          value={priority}
          labelOf={priorityLabel}
          disabled={isCreating}
          onChange={setPriority}
        />

        <div>
          <label htmlFor="new-item-assignee" className={FIELD_LABEL}>
            Assignee
          </label>
          <select
            id="new-item-assignee"
            value={assigneeUserId}
            disabled={isCreating}
            onChange={(event) => setAssigneeUserId(event.target.value)}
            className="field"
          >
            <option value="">Nobody</option>
            {members.map(({ userId, user }) => (
              <option key={userId} value={userId}>
                {user.displayName || user.email}
              </option>
            ))}
          </select>
        </div>

        {error && (
          <p role="alert" className={ALERT}>
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={discard} disabled={isCreating} className={BUTTON_SECONDARY}>
            Cancel
          </button>
          <button
            type="submit"
            disabled={isCreating || !canCreate}
            className={BUTTON_PRIMARY}
          >
            {isCreating ? "Creating…" : "Create item"}
          </button>
        </div>
      </form>
    </Dialog>
  );
};

const Choice = <T extends string>({
  label,
  options,
  value,
  labelOf,
  disabled,
  onChange,
}: {
  label: string;
  options: readonly T[];
  value: T;
  labelOf: (value: T) => string;
  disabled: boolean;
  onChange: (value: T) => void;
}): React.ReactElement => (
  <fieldset disabled={disabled}>
    <legend className={FIELD_LABEL}>{label}</legend>
    <div className="grid grid-cols-4 overflow-hidden rounded-md border border-line">
      {options.map((option) => (
        <label
          key={option}
          className="flex h-10 cursor-pointer items-center justify-center border-l border-line text-sm text-ink-secondary transition-colors first:border-l-0 hover:bg-hover has-[:checked]:bg-subtle has-[:checked]:font-semibold has-[:checked]:text-ink has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-focus md:h-9"
        >
          <input
            type="radio"
            name={`new-item-${label}`}
            value={option}
            checked={value === option}
            onChange={() => onChange(option)}
            className="sr-only"
          />
          {labelOf(option)}
        </label>
      ))}
    </div>
  </fieldset>
);
