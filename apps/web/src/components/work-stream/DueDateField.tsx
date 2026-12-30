import React, { useRef, useState } from "react";
import { X } from "lucide-react";

import { DUE_DATE_MAX, DUE_DATE_MIN, formatDay } from "../../services/due-date";
import { DueMark } from "../ui/WorkItemMarks";

interface DueDateFieldProps {
  dueDate: string | null;
  /** Finished work and ideas are never late. */
  isOpen: boolean;
  canEdit: boolean;
  /** Saves the change. Answers whether it was saved. */
  onSave: (dueDate: string | null) => Promise<boolean>;
}

export const DueDateField: React.FC<DueDateFieldProps> = ({
  dueDate,
  isOpen,
  canEdit,
  onSave,
}) => {
  const [draft, setDraft] = useState(dueDate ?? "");
  const [wasRefused, setWasRefused] = useState(false);
  /** A typed date passes through other valid ones, so it waits until the field is left. */
  const isTyping = useRef(false);

  // Someone else can change it too, and a slow save answers late. Neither may replace
  // what is being typed by then.
  const [shown, setShown] = useState(dueDate);
  if (shown !== dueDate) {
    setShown(dueDate);
    if (draft === (shown ?? "")) setDraft(dueDate ?? "");
  }

  if (!canEdit) {
    return (
      <span className="flex min-h-10 flex-wrap items-center gap-x-3 px-2 md:min-h-8">
        {dueDate ? formatDay(dueDate) : <span className="text-ink-muted">None</span>}
        {dueDate && isOpen && <DueMark dueDate={dueDate} isBrief />}
      </span>
    );
  }

  const save = async (next: string | null): Promise<void> => {
    if (next === dueDate) return;
    if (!(await onSave(next))) {
      setDraft((current) => (current === (next ?? "") ? (dueDate ?? "") : current));
    }
  };

  const finish = (field: HTMLInputElement): void => {
    isTyping.current = false;
    // Half a date reads as empty, which would erase the one that is saved.
    if (!field.validity.valid) {
      field.value = "";
      setDraft(dueDate ?? "");
      setWasRefused(true);
      return;
    }
    void save(field.value || null);
  };

  return (
    <>
      <span className="flex items-center">
        <input
          type="date"
          min={DUE_DATE_MIN}
          max={DUE_DATE_MAX}
          aria-label="Due date"
          value={draft}
          onPointerDown={() => {
            isTyping.current = false;
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
            else if (event.key !== "Tab") isTyping.current = true;
          }}
          onChange={(event) => {
            setDraft(event.target.value);
            setWasRefused(false);
            // Picked in the calendar: that is a whole choice.
            if (!isTyping.current && event.target.validity.valid) {
              void save(event.target.value || null);
            }
          }}
          onBlur={(event) => finish(event.currentTarget)}
          className={`field-quiet h-10 min-w-0 flex-1 px-2 tabular-nums md:h-8 ${
            draft ? "" : "text-ink-muted"
          }`}
        />
        {dueDate && (
          <button
            type="button"
            onClick={() => void save(null)}
            aria-label="Remove the due date"
            title="Remove the due date"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded text-ink-muted transition-colors hover:bg-hover hover:text-ink md:h-8 md:w-8"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </span>
      {dueDate && isOpen && <DueMark dueDate={dueDate} isBrief className="px-2 pb-1" />}
      {wasRefused && (
        <span role="alert" className="block px-2 pb-1 text-[13px] text-danger">
          Use a whole date from 2000 to 2099. Nothing was changed.
        </span>
      )}
    </>
  );
};
