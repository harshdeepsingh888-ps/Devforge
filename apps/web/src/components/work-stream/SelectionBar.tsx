import React, { useState } from "react";
import { ChevronDown, X } from "lucide-react";

import { usePeople } from "../../context/PeopleContext";
import { heatOf } from "../../services/board";
import { COMMENT_MAX_LENGTH } from "../../services/comments";
import { DUE_DATE_MAX, DUE_DATE_MIN } from "../../services/due-date";
import { itemCount } from "../../services/item-selection";
import { priorityLabel } from "../../services/labels";
import { canTakeWork } from "../../services/members";
import type {
  ItemsChange,
  WorkItem,
  WorkItemPriority,
  WorkflowState,
} from "../../types/api.types";
import { Avatar } from "../ui/Avatar";
import { Dialog } from "../ui/Dialog";
import { GrowingText } from "../ui/GrowingText";
import { Menu, MenuHeading, MenuItem } from "../ui/Menu";
import { StateMark } from "../ui/StateMark";
import { TooLong } from "../ui/TooLong";
import { BUTTON_PRIMARY, BUTTON_QUIET, BUTTON_SECONDARY, BUTTON_ICON } from "../ui/controls";

const PRIORITIES: WorkItemPriority[] = ["URGENT", "HIGH", "MEDIUM", "LOW"];

/** What can be done with the selected items of the list, all at once. */
export const SelectionBar: React.FC<{
  items: WorkItem[];
  states: readonly WorkflowState[];
  isSaving: boolean;
  /** What the last change did. */
  outcome: string | null;
  onChange: (change: ItemsChange) => void;
  onClear: () => void;
}> = ({ items, states, isSaving, outcome, onChange, onClear }) => {
  const { members } = usePeople();
  const [asking, setAsking] = useState<"DROP" | "DUE" | null>(null);

  const menu = (
    label: string,
    children: React.ReactNode,
  ): React.ReactNode => (
    <Menu
      trigger={
        <>
          {label}
          <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
        </>
      }
      className={BUTTON_QUIET}
    >
      <MenuHeading>
        {label} of {itemCount(items.length)}
      </MenuHeading>
      {children}
    </Menu>
  );

  return (
    <section
      aria-label="Selected items"
      className="flex shrink-0 flex-wrap items-center gap-x-1 gap-y-0.5 border-t border-line-strong bg-card px-4 py-2 text-sm md:px-6"
    >
      <span role="status" className="mr-2 flex min-h-10 min-w-0 flex-1 items-center gap-2 md:min-h-8 md:flex-none">
        <span className="shrink-0 font-semibold tabular-nums">{items.length} selected</span>
        <span className="min-w-0 text-ink-secondary">{isSaving ? "Changing…" : outcome}</span>
      </span>
      <button
        type="button"
        onClick={onClear}
        aria-label="Clear the selection"
        title="Clear the selection"
        className={`${BUTTON_ICON} md:order-last md:ml-auto`}
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>

      <fieldset disabled={isSaving} className="-mx-2.5 flex min-w-0 basis-full flex-wrap md:mx-0 md:basis-auto">
        {menu(
          "State",
          states
            .filter((state) => heatOf(state) !== "dropped")
            .map((state) => (
              <MenuItem
                key={state.id}
                mark={<StateMark state={state} states={states} />}
                onSelect={() => onChange({ targetStateId: state.id })}
              >
                {state.name}
              </MenuItem>
            )),
        )}
        {menu(
          "Priority",
          PRIORITIES.map((priority) => (
            <MenuItem key={priority} onSelect={() => onChange({ priority })}>
              {priorityLabel(priority)}
            </MenuItem>
          )),
        )}
        {menu(
          "Assignee",
          <>
            <MenuItem onSelect={() => onChange({ assigneeUserId: null })}>Nobody</MenuItem>
            {members.filter(canTakeWork).map(({ userId, user }) => (
              <MenuItem
                key={userId}
                mark={<Avatar name={user.displayName} tone={userId} />}
                onSelect={() => onChange({ assigneeUserId: userId })}
              >
                {user.displayName || user.email}
              </MenuItem>
            ))}
          </>,
        )}
        <button type="button" onClick={() => setAsking("DUE")} className={BUTTON_QUIET}>
          Due date
        </button>
        <button type="button" onClick={() => setAsking("DROP")} className={BUTTON_QUIET}>
          Won't do
        </button>
      </fieldset>

      {asking === "DUE" && (
        <DueDateDialog
          count={items.length}
          onClose={() => setAsking(null)}
          onChoose={(dueDate) => {
            setAsking(null);
            onChange({ dueDate });
          }}
        />
      )}
      {asking === "DROP" && (
        <DropDialog
          count={items.length}
          onClose={() => setAsking(null)}
          onDrop={(reason) => {
            setAsking(null);
            onChange({ drop: reason ? { reason } : {} });
          }}
        />
      )}
    </section>
  );
};

const DueDateDialog: React.FC<{
  count: number;
  onClose: () => void;
  onChoose: (dueDate: string | null) => void;
}> = ({ count, onClose, onChoose }) => {
  const [day, setDay] = useState("");
  return (
    <Dialog title={`Due date of ${itemCount(count)}`} onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onChoose(day);
        }}
      >
        <input
          data-first-field
          type="date"
          required
          min={DUE_DATE_MIN}
          max={DUE_DATE_MAX}
          aria-label="Due date"
          value={day}
          onChange={(event) => setDay(event.target.value)}
          className="field h-10 tabular-nums"
        />
        <div className="mt-6 flex flex-wrap justify-end gap-2">
          <button type="button" onClick={() => onChoose(null)} className={BUTTON_SECONDARY}>
            Remove the due date
          </button>
          <button type="submit" className={BUTTON_PRIMARY}>
            Set
          </button>
        </div>
      </form>
    </Dialog>
  );
};

const DropDialog: React.FC<{
  count: number;
  onClose: () => void;
  onDrop: (reason: string) => void;
}> = ({ count, onClose, onDrop }) => {
  const [text, setText] = useState("");
  const reason = text.trim();
  const isTooLong = reason.length > COMMENT_MAX_LENGTH;
  return (
    <Dialog title={`Decide against ${itemCount(count)}?`} onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!isTooLong) onDrop(reason);
        }}
      >
        <p className="text-ink-secondary">
          They leave the board and count neither as done nor as open. You find them in the list and
          can take them up again. Items in them stay as they are, and so does what is done already.
        </p>
        <label className="mt-4 block">
          <span className="mb-1 block text-[13px] text-ink-secondary">
            Why not? (optional, a comment on each)
          </span>
          <GrowingText
            data-first-field
            value={text}
            onChange={(event) => setText(event.target.value)}
            className="field min-h-20"
          />
        </label>
        <TooLong text={reason} limit={COMMENT_MAX_LENGTH} />
        <div className="mt-6 flex justify-end gap-2">
          <button type="button" onClick={onClose} className={BUTTON_SECONDARY}>
            Cancel
          </button>
          <button type="submit" disabled={isTooLong} className={BUTTON_PRIMARY}>
            Won't do
          </button>
        </div>
      </form>
    </Dialog>
  );
};
