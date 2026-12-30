import React, { useState } from "react";
import { ChevronDown, CornerLeftUp } from "lucide-react";

import { api } from "../../api/api";
import { usePeople } from "../../context/PeopleContext";
import { isIdea, parentTypesFor, typesFor } from "../../services/board";
import { priorityLabel, typeLabel } from "../../services/labels";
import type {
  UpdateWorkItemInput,
  WorkItem,
  WorkItemPriority,
  WorkItemType,
} from "../../types/api.types";
import { Avatar } from "../ui/Avatar";
import { TypeIcon } from "../ui/WorkItemMarks";
import { BUTTON_PRIMARY, BUTTON_QUIET } from "../ui/controls";
import { openOnArrow } from "../ui/open-on-arrow";
import { DueDateField } from "./DueDateField";

const PRIORITIES: WorkItemPriority[] = ["URGENT", "HIGH", "MEDIUM", "LOW"];
const NEW_TEAM = "new-team";

interface ItemPropertiesProps {
  workspaceId: string;
  item: WorkItem;
  allItems: WorkItem[];
  canEdit: boolean;
  canCreateTeam: boolean;
  /** Neither finished nor an idea. */
  isOpen: boolean;
  /** Saves the change. Answers whether it was saved. */
  onSave: (updates: UpdateWorkItemInput) => Promise<boolean>;
  onOpenItem: (item: WorkItem) => void;
}

export const ItemProperties: React.FC<ItemPropertiesProps> = ({
  workspaceId,
  item,
  allItems,
  canEdit,
  canCreateTeam,
  isOpen,
  onSave,
  onOpenItem,
}) => {
  const { members, membersById, teams } = usePeople();
  const [points, setPoints] = useState(item.storyPoints?.toString() ?? "");
  const [werePointsRefused, setPointsRefused] = useState(false);
  const [isNamingTeam, setIsNamingTeam] = useState(false);
  const [isChoosingEpic, setIsChoosingEpic] = useState(false);

  // Someone else can change them too. Leaving the field must not put the old
  // number back.
  const [shownPoints, setShownPoints] = useState(item.storyPoints);
  if (shownPoints !== item.storyPoints) {
    setShownPoints(item.storyPoints);
    setPoints(item.storyPoints?.toString() ?? "");
  }

  const type = item.type ?? "TASK";
  const assignee = membersById.get(item.assigneeUserId ?? "");
  const parent = allItems.find(({ id }) => id === item.parentId);
  const parents = allItems.filter(
    (candidate) =>
      candidate.id !== item.id &&
      !isIdea(candidate) &&
      parentTypesFor(type).includes(candidate.type ?? "TASK"),
  );

  const epics = allItems.filter(
    (candidate) =>
      candidate.id !== item.id && candidate.type === "EPIC" && !isIdea(candidate),
  );

  /** The new type and what it can belong to, in one save. */
  const changeType = (next: WorkItemType): void => {
    const isNewFeature = next === "FEATURE" && type !== "FEATURE";
    setIsChoosingEpic(isNewFeature && parent?.type !== "EPIC");
    if (next === type || (isNewFeature && parent?.type !== "EPIC")) return;
    void onSave({ type: next, ...(next === "EPIC" && item.parentId && { parentId: null }) });
  };

  const savePoints = async (field: HTMLInputElement): Promise<void> => {
    // A stray "e" or "-" reads as empty, which would erase the points.
    if (!field.validity.valid) {
      field.value = "";
      setPoints(item.storyPoints?.toString() ?? "");
      setPointsRefused(true);
      return;
    }
    const next = points.trim() === "" ? null : Number(points);
    if (next === (item.storyPoints ?? null)) return;

    if (!(await onSave({ storyPoints: next }))) {
      setPoints(item.storyPoints?.toString() ?? "");
    }
  };

  return (
    <dl className="grid grid-cols-[96px_minmax(0,1fr)] items-center gap-y-0.5 text-sm [&>dt]:text-ink-muted">
      <dt>Type</dt>
      <dd className="flex items-center pl-2">
        <TypeIcon type={isChoosingEpic ? "FEATURE" : type} />
        <Choice
          label="Type"
          value={isChoosingEpic ? "FEATURE" : type}
          disabled={!canEdit}
          onChange={(value) => changeType(value as WorkItemType)}
        >
          {typesFor(item, allItems).map((option) => {
            const lacksEpic = option === "FEATURE" && type !== "FEATURE" && epics.length === 0;
            return (
              <option key={option} value={option} disabled={lacksEpic}>
                {typeLabel(option)}
                {lacksEpic && " (needs an epic)"}
              </option>
            );
          })}
        </Choice>
      </dd>
      {isChoosingEpic && (
        <dd className="col-span-2 mb-2 rounded-md border border-line p-3">
          <label htmlFor="feature-epic" className="mb-2 block">
            Which epic does the feature belong to?
          </label>
          <select
            id="feature-epic"
            autoFocus
            value=""
            onKeyDown={openOnArrow}
            onChange={(event) => {
              setIsChoosingEpic(false);
              void onSave({ type: "FEATURE", parentId: event.target.value });
            }}
            className="field"
          >
            <option value="" disabled>
              Choose an epic
            </option>
            {epics.map((epic) => (
              <option key={epic.id} value={epic.id}>
                {epic.title}
              </option>
            ))}
          </select>
          <div className="mt-2 flex justify-end">
            <button type="button" onClick={() => setIsChoosingEpic(false)} className={BUTTON_QUIET}>
              Do not change it
            </button>
          </div>
        </dd>
      )}

      <dt>Priority</dt>
      <dd>
        <Choice
          label="Priority"
          value={item.priority ?? "MEDIUM"}
          disabled={!canEdit}
          onChange={(value) => void onSave({ priority: value as WorkItemPriority })}
        >
          {PRIORITIES.map((priority) => (
            <option key={priority} value={priority}>
              {priorityLabel(priority)}
            </option>
          ))}
        </Choice>
      </dd>

      <dt>Assignee</dt>
      <dd className="flex items-center gap-1 pl-2">
        {assignee && <Avatar name={assignee.user.displayName} tone={assignee.userId} />}
        <Choice
          label="Assignee"
          value={item.assigneeUserId ?? ""}
          disabled={!canEdit}
          className={assignee ? "" : "-ml-2"}
          onChange={(value) => void onSave({ assigneeUserId: value || null })}
        >
          <option value="">Nobody</option>
          {members.map(({ userId, user }) => (
            <option key={userId} value={userId}>
              {user.displayName || user.email}
            </option>
          ))}
          {item.assigneeUserId && !assignee && (
            <option value={item.assigneeUserId} disabled>
              Someone who left
            </option>
          )}
        </Choice>
      </dd>

      <dt>Points</dt>
      <dd>
        <input
          type="number"
          min={0}
          max={1000}
          step={1}
          aria-label="Story points"
          value={points}
          placeholder="Not estimated"
          disabled={!canEdit}
          onChange={(event) => {
            setPoints(event.target.value);
            setPointsRefused(false);
          }}
          onBlur={(event) => void savePoints(event.currentTarget)}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
          }}
          className="field-quiet h-10 w-full px-2 tabular-nums [appearance:textfield] md:h-8 [&::-webkit-inner-spin-button]:appearance-none"
        />
      </dd>

      {werePointsRefused && (
        <dd role="alert" className="col-start-2 px-2 pb-1 text-[13px] text-danger">
          Points are a whole number from 0 to 1000.
        </dd>
      )}

      <dt>Due date</dt>
      <dd>
        <DueDateField
          dueDate={item.dueDate ?? null}
          isOpen={isOpen}
          canEdit={canEdit}
          onSave={(dueDate) => onSave({ dueDate })}
        />
      </dd>

      <dt>Team</dt>
      <dd>
        <Choice
          label="Team"
          value={item.teamId ?? ""}
          disabled={!canEdit}
          onChange={(value) =>
            value === NEW_TEAM
              ? setIsNamingTeam(true)
              : void onSave({ teamId: value || null })
          }
        >
          <option value="">No team</option>
          {teams.map((team) => (
            <option key={team.id} value={team.id}>
              {team.name}
            </option>
          ))}
          {item.teamId && !teams.some(({ id }) => id === item.teamId) && (
            <option value={item.teamId} disabled>
              A team that is gone
            </option>
          )}
          {canCreateTeam && <option value={NEW_TEAM}>New team…</option>}
        </Choice>
      </dd>
      {isNamingTeam && (
        <dd className="col-span-2 py-1">
          <NewTeamForm
            workspaceId={workspaceId}
            onClose={() => setIsNamingTeam(false)}
            onCreated={(teamId) => {
              setIsNamingTeam(false);
              void onSave({ teamId });
            }}
          />
        </dd>
      )}

      {type !== "EPIC" && (
        <>
          <dt>Belongs to</dt>
          <dd className="flex items-center">
            <Choice
              label="Belongs to"
              value={item.parentId ?? ""}
              disabled={!canEdit}
              onChange={(value) => void onSave({ parentId: value || null })}
            >
              {/* A feature always has an epic; anything else may stand alone. */}
              {(type !== "FEATURE" || !item.parentId) && (
                <option value="" disabled={type === "FEATURE"}>
                  {type === "FEATURE" ? "Choose an epic" : "Nothing"}
                </option>
              )}
              {parents.map((candidate) => (
                <option key={candidate.id} value={candidate.id}>
                  {typeLabel(candidate.type)}: {candidate.title}
                </option>
              ))}
              {item.parentId && !parents.some(({ id }) => id === item.parentId) && (
                <option value={item.parentId} disabled>
                  {parent?.title ?? "An item that is gone"}
                </option>
              )}
            </Choice>
            {parent && (
              <button
                type="button"
                onClick={() => onOpenItem(parent)}
                aria-label={`Open ${parent.title}`}
                title={`Open ${parent.title}`}
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded text-ink-muted transition-colors hover:bg-hover hover:text-ink md:h-8 md:w-8"
              >
                <CornerLeftUp className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </dd>
        </>
      )}
    </dl>
  );
};

/** The browser's own select, dressed as text until it is pointed at. */
const Choice: React.FC<{
  label: string;
  value: string;
  disabled: boolean;
  className?: string;
  onChange: (value: string) => void;
  children: React.ReactNode;
}> = ({ label, value, disabled, className = "", onChange, children }) => (
  <span className={`group/choice relative block min-w-0 flex-1 ${className}`}>
    <select
      aria-label={label}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={openOnArrow}
      className="field-quiet h-10 w-full appearance-none truncate pl-2 pr-7 md:h-8 [&>option]:bg-card [&>option]:text-ink"
    >
      {children}
    </select>
    {!disabled && (
      <ChevronDown
        className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted"
        aria-hidden="true"
      />
    )}
  </span>
);

const NewTeamForm: React.FC<{
  workspaceId: string;
  onClose: () => void;
  onCreated: (teamId: string) => void;
}> = ({ workspaceId, onClose, onCreated }) => {
  const { addTeam } = usePeople();
  const [name, setName] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (!name.trim() || isSaving) return;

    setIsSaving(true);
    setError(null);
    try {
      const team = await api.createTeam(workspaceId, name.trim());
      addTeam(team);
      onCreated(team.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The team could not be created.");
      setIsSaving(false);
    }
  };

  return (
    <form onSubmit={(event) => void handleSubmit(event)} className="space-y-2">
      <input
        type="text"
        autoFocus
        aria-label="Team name"
        placeholder="Team name"
        value={name}
        disabled={isSaving}
        onChange={(event) => setName(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            // Only this form closes, not the item.
            event.nativeEvent.stopImmediatePropagation();
            onClose();
          }
        }}
        className="field"
      />
      {error && (
        <p role="alert" className="text-[13px] text-danger">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-1.5">
        <button type="button" onClick={onClose} disabled={isSaving} className={BUTTON_QUIET}>
          Cancel
        </button>
        <button type="submit" disabled={isSaving || !name.trim()} className={`${BUTTON_PRIMARY} md:h-8`}>
          {isSaving ? "Creating…" : "Create team"}
        </button>
      </div>
    </form>
  );
};
