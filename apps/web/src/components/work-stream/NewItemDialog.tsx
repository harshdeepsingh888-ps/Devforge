import React, { useState } from "react";

import { api } from "../../api/api";
import { isIdea, parentTypesFor } from "../../services/board";
import { priorityLabel, typeLabel } from "../../services/labels";
import { TITLE_MAX_LENGTH } from "../../services/text-limits";
import type { WorkItem, WorkItemPriority, WorkItemType } from "../../types/api.types";
import { Dialog } from "../ui/Dialog";
import { TooLong } from "../ui/TooLong";
import { ALERT, BUTTON_PRIMARY, BUTTON_SECONDARY, FIELD_LABEL } from "../ui/controls";

const TYPES: WorkItemType[] = ["TASK", "BUG", "FEATURE", "EPIC"];
const PRIORITIES: WorkItemPriority[] = ["LOW", "MEDIUM", "HIGH", "URGENT"];

interface NewItemDialogProps {
  workspaceId: string;
  projectId: string;
  items: WorkItem[];
  /** The item the new one goes under, when it was opened from there. */
  parent: WorkItem | null;
  onClose: () => void;
  onCreated: (item: WorkItem) => void;
}

export const NewItemDialog: React.FC<NewItemDialogProps> = ({
  workspaceId,
  projectId,
  items,
  parent,
  onClose,
  onCreated,
}) => {
  const [title, setTitle] = useState("");
  const [type, setType] = useState<WorkItemType>(
    parent?.type === "EPIC" ? "FEATURE" : "TASK",
  );
  const [parentId, setParentId] = useState(parent?.id ?? "");
  const [priority, setPriority] = useState<WorkItemPriority>("MEDIUM");
  const [isCreating, setIsCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
  const handleSubmit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (!title.trim() || isTooLong || isCreating) return;

    setIsCreating(true);
    setError(null);
    try {
      onCreated(
        await api.createWorkItem(
          workspaceId,
          projectId,
          title.trim(),
          priority,
          type,
          parentId || null,
        ),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "The item could not be created.");
      setIsCreating(false);
    }
  };

  return (
    <Dialog title="New item" onClose={onClose} locked={isCreating}>
      <form onSubmit={(event) => void handleSubmit(event)} className="space-y-5">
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

        {error && (
          <p role="alert" className={ALERT}>
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} disabled={isCreating} className={BUTTON_SECONDARY}>
            Cancel
          </button>
          <button
            type="submit"
            disabled={isCreating || !title.trim() || isTooLong || (needsParent && !parentId)}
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
