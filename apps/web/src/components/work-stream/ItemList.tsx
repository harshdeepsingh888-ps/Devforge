import React, { useRef, useState } from "react";

import { usePeople } from "../../context/PeopleContext";
import { blockedBy, finishedInside, heatOf, sortByUrgency } from "../../services/board";
import { afterTick } from "../../services/item-selection";
import type { ItemsChange, WorkItem, WorkflowState } from "../../types/api.types";
import { Avatar } from "../ui/Avatar";
import { StateMark } from "../ui/StateMark";
import {
  BlockedMark,
  DueMark,
  FinishedInsideMark,
  ItemKey,
  NextMark,
  PriorityMark,
  TypeMark,
} from "../ui/WorkItemMarks";
import type { ItemActions } from "./Board";
import { ItemLink } from "./ItemLink";
import { SelectionBar } from "./SelectionBar";

interface ItemListProps extends Pick<ItemActions, "hrefOf" | "onOpen"> {
  items: WorkItem[];
  allItems: WorkItem[];
  states: readonly WorkflowState[];
  selectedItemId: string | null;
  canEdit: boolean;
  /** Changes these items. Answers with what was done. */
  onChangeItems: (itemIds: string[], change: ItemsChange) => Promise<string>;
}

const COLUMN = "list-column px-3";

/** The same work as the board, as one table grouped by state. */
export const ItemList: React.FC<ItemListProps> = ({
  items,
  allItems,
  states,
  selectedItemId,
  hrefOf,
  onOpen,
  canEdit,
  onChangeItems,
}) => {
  const { membersById } = usePeople();
  const titles = new Map(allItems.map(({ id, title }) => [id, title]));
  const sorted = sortByUrgency(items);
  const readyToFinish = finishedInside(allItems, states);
  // Work in progress first: that is what a list is opened to look at.
  const groups = [
    ...states.filter((state) => heatOf(state) === "hot"),
    ...states.filter((state) => heatOf(state) !== "hot"),
  ];
  const groupOf = (state: WorkflowState): WorkItem[] =>
    sorted.filter((item) => item.workflowStateId === state.id);
  const order = groups.flatMap(groupOf).map(({ id }) => id);

  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const lastTicked = useRef<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [outcome, setOutcome] = useState<string | null>(null);
  // Nobody should change what a filter hides from them.
  const shownIds = new Set(items.map(({ id }) => id));
  if ([...ticked].some((id) => !shownIds.has(id))) {
    setTicked(new Set([...ticked].filter((id) => shownIds.has(id))));
  }
  const tick = (next: ReadonlySet<string>): void => {
    setTicked(next);
    setOutcome(null);
  };
  const changeTicked = async (change: ItemsChange): Promise<void> => {
    setIsSaving(true);
    try {
      setOutcome(await onChangeItems(order.filter((id) => ticked.has(id)), change));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <>
    <div className="item-list min-h-0 flex-1 overflow-y-auto px-4 pb-6 md:px-6">
      <table className="w-full border-collapse text-sm">
        <thead className="list-head">
          <tr className="text-left text-[13px] text-ink-muted [&>th]:h-9 [&>th]:font-normal">
            {canEdit && (
              <th scope="col" className="w-9">
                <span className="sr-only">Select</span>
              </th>
            )}
            <th scope="col" className="pr-3">Item</th>
            <th scope="col" className={`${COLUMN} w-[112px]`}>Type</th>
            <th scope="col" className={`${COLUMN} w-[112px]`}>Priority</th>
            <th scope="col" className={`${COLUMN} w-[80px] text-right`}>Points</th>
            <th scope="col" className="list-assignee pl-3">Assignee</th>
          </tr>
        </thead>
        {groups.map((state) => {
          const group = groupOf(state);
          const tickedHere = group.filter(({ id }) => ticked.has(id)).length;
          if (group.length === 0) return null;
          const isOpen = ["cold", "hot"].includes(heatOf(state));

          return (
            <tbody key={state.id}>
              <tr>
                {canEdit && (
                  <td className="sticky top-0 z-10 w-9 bg-page pb-1.5 pt-5 align-middle">
                    <Tick
                      label={`Select all in ${state.name}`}
                      checked={tickedHere === group.length}
                      isPartial={tickedHere > 0 && tickedHere < group.length}
                      disabled={isSaving}
                      onChange={() => {
                        const next = new Set(ticked);
                        for (const { id } of group) {
                          if (tickedHere === group.length) next.delete(id);
                          else next.add(id);
                        }
                        tick(next);
                      }}
                    />
                  </td>
                )}
                <th
                  scope="rowgroup"
                  colSpan={5}
                  className="sticky top-0 z-10 bg-page pb-1.5 pt-5 text-left font-semibold"
                >
                  <span className="flex items-center gap-2">
                    <StateMark state={state} states={states} />
                    {state.name}
                    <span className="font-normal tabular-nums text-ink-muted">
                      {group.length}
                    </span>
                  </span>
                </th>
              </tr>
              {group.map((item) => {
                const assignee = membersById.get(item.assigneeUserId ?? "");
                const waitsFor = blockedBy(item, allItems, states);
                const isFinishedInside = readyToFinish.has(item.id);
                const parent = item.parentId ? titles.get(item.parentId) : undefined;

                return (
                  <tr
                    key={item.id}
                    className={`relative h-12 border-t border-line transition-colors md:h-11 ${
                      item.id === selectedItemId || ticked.has(item.id)
                        ? "bg-subtle"
                        : "hover:bg-hover"
                    }`}
                  >
                    {canEdit && (
                      <td className="w-9 align-middle">
                        <Tick
                          label={`Select ${item.key} ${item.title}`}
                          checked={ticked.has(item.id)}
                          disabled={isSaving}
                          onChange={(isRange) => {
                            tick(afterTick(ticked, order, item.id, lastTicked.current, isRange));
                            lastTicked.current = item.id;
                          }}
                        />
                      </td>
                    )}
                    <td className="py-2 pr-3">
                      <span className="list-title flex min-w-0 flex-col gap-x-3 gap-y-0.5">
                        <span className="list-line flex min-w-0 flex-col gap-x-3 gap-y-0.5">
                          <ItemKey itemKey={item.key} className="list-inline" />
                          <ItemLink
                            item={item}
                            href={hrefOf(item)}
                            onOpen={onOpen}
                            className="font-medium"
                          />
                          {parent && (
                            <span className="list-inline min-w-0 shrink-[99] truncate text-[13px] text-ink-muted">
                              {parent}
                            </span>
                          )}
                          <span className="list-marks flex flex-wrap gap-x-3">
                            <TypeMark type={item.type} />
                            <PriorityMark priority={item.priority} />
                            <NextMark isNext={Boolean(item.nextSince)} />
                            {isOpen && <DueMark dueDate={item.dueDate} />}
                            <BlockedMark by={waitsFor} />
                            <FinishedInsideMark isFinished={isFinishedInside} />
                          </span>
                        </span>
                        {((isOpen && item.dueDate) ||
                          item.nextSince ||
                          waitsFor.length > 0 ||
                          isFinishedInside) && (
                          <span className="list-flags shrink-0 flex-wrap gap-x-3">
                            <NextMark isNext={Boolean(item.nextSince)} />
                            {isOpen && <DueMark dueDate={item.dueDate} />}
                            <BlockedMark by={waitsFor} />
                            <FinishedInsideMark isFinished={isFinishedInside} />
                          </span>
                        )}
                      </span>
                    </td>
                    <td className={COLUMN}><TypeMark type={item.type} /></td>
                    <td className={COLUMN}><PriorityMark priority={item.priority} /></td>
                    <td className={`${COLUMN} text-right tabular-nums text-ink-secondary`}>
                      {item.storyPoints}
                    </td>
                    <td className="pl-3">
                      {assignee && (
                        <span className="flex items-center gap-2 text-ink-secondary">
                          <Avatar name={assignee.user.displayName} tone={assignee.userId} />
                          <span className="list-inline truncate">
                            {assignee.user.displayName}
                          </span>
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          );
        })}
      </table>
    </div>
    {ticked.size > 0 && (
      <SelectionBar
        items={sorted.filter(({ id }) => ticked.has(id))}
        states={states}
        isSaving={isSaving}
        outcome={outcome}
        onChange={(change) => void changeTicked(change)}
        onClear={() => tick(new Set())}
      />
    )}
    </>
  );
};

/** Lies above the link that covers the whole row, and is larger than it looks. */
const Tick: React.FC<{
  label: string;
  checked: boolean;
  isPartial?: boolean;
  disabled: boolean;
  onChange: (isRange: boolean) => void;
}> = ({ label, checked, isPartial = false, disabled, onChange }) => (
  <label className="relative z-[1] -my-1 -ml-3 flex h-11 w-11 cursor-pointer items-center justify-center md:h-9">
    <input
      type="checkbox"
      aria-label={label}
      checked={checked}
      disabled={disabled}
      ref={(input) => {
        if (input) input.indeterminate = isPartial;
      }}
      onChange={(event) => onChange((event.nativeEvent as MouseEvent).shiftKey === true)}
      className="h-4 w-4 cursor-pointer accent-accent"
    />
  </label>
);
