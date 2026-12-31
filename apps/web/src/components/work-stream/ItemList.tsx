import React from "react";

import { usePeople } from "../../context/PeopleContext";
import { blockedBy, heatOf, sortByUrgency } from "../../services/board";
import type { WorkItem, WorkflowState } from "../../types/api.types";
import { Avatar } from "../ui/Avatar";
import { StateMark } from "../ui/StateMark";
import { BlockedMark, DueMark, ItemKey, NextMark, PriorityMark, TypeMark } from "../ui/WorkItemMarks";
import type { ItemActions } from "./Board";
import { ItemLink } from "./ItemLink";

interface ItemListProps extends Pick<ItemActions, "hrefOf" | "onOpen"> {
  items: WorkItem[];
  allItems: WorkItem[];
  states: readonly WorkflowState[];
  selectedItemId: string | null;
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
}) => {
  const { membersById } = usePeople();
  const titles = new Map(allItems.map(({ id, title }) => [id, title]));
  const sorted = sortByUrgency(items);
  // Work in progress first: that is what a list is opened to look at.
  const groups = [
    ...states.filter((state) => heatOf(state) === "hot"),
    ...states.filter((state) => heatOf(state) !== "hot"),
  ];

  return (
    <div className="item-list min-h-0 flex-1 overflow-y-auto px-4 pb-6 md:px-6">
      <table className="w-full border-collapse text-sm">
        <thead className="list-head">
          <tr className="text-left text-[13px] text-ink-muted [&>th]:h-9 [&>th]:font-normal">
            <th scope="col" className="pr-3">Item</th>
            <th scope="col" className={`${COLUMN} w-[112px]`}>Type</th>
            <th scope="col" className={`${COLUMN} w-[112px]`}>Priority</th>
            <th scope="col" className={`${COLUMN} w-[80px] text-right`}>Points</th>
            <th scope="col" className="list-assignee pl-3">Assignee</th>
          </tr>
        </thead>
        {groups.map((state) => {
          const group = sorted.filter((item) => item.workflowStateId === state.id);
          if (group.length === 0) return null;
          const isOpen = ["cold", "hot"].includes(heatOf(state));

          return (
            <tbody key={state.id}>
              <tr>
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
                const parent = item.parentId ? titles.get(item.parentId) : undefined;

                return (
                  <tr
                    key={item.id}
                    className={`relative h-12 border-t border-line transition-colors md:h-11 ${
                      item.id === selectedItemId ? "bg-subtle" : "hover:bg-hover"
                    }`}
                  >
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
                          </span>
                        </span>
                        {((isOpen && item.dueDate) || item.nextSince || waitsFor.length > 0) && (
                          <span className="list-flags shrink-0 flex-wrap gap-x-3">
                            <NextMark isNext={Boolean(item.nextSince)} />
                            {isOpen && <DueMark dueDate={item.dueDate} />}
                            <BlockedMark by={waitsFor} />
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
  );
};
