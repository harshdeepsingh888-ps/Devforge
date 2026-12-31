import React, { useState } from "react";
import { ArrowRight, Ban, MoreHorizontal, Plus, Trash2 } from "lucide-react";

import { usePeople } from "../../context/PeopleContext";
import {
  blockedBy,
  finishedInside,
  heatOf,
  nextStates,
  sortByUrgency,
  stateBeforeReview,
  type Heat,
} from "../../services/board";
import type { WorkItem, WorkflowDetails, WorkflowState } from "../../types/api.types";
import { Avatar } from "../ui/Avatar";
import { Menu, MenuHeading, MenuItem, MenuLine } from "../ui/Menu";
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
import { BUTTON_ICON } from "../ui/controls";
import { ItemLink } from "./ItemLink";

/** What the board and the list can do with an item. */
export interface ItemActions {
  /** The item's own address, so it can be opened in a new tab. */
  hrefOf: (item: WorkItem) => string;
  onOpen: (item: WorkItem) => void;
  onMove: (item: WorkItem, target: WorkflowState) => void;
  onDelete: (item: WorkItem) => void;
  onDrop: (item: WorkItem) => void;
}

interface BoardProps extends ItemActions {
  items: WorkItem[];
  /** Every item of the project, to name parents that a filter hides. */
  allItems: WorkItem[];
  workflow: WorkflowDetails;
  selectedItemId: string | null;
  canEdit: boolean;
  /** Only for those who may add the column. */
  onAddReview?: (() => void) | undefined;
  onShowList: () => void;
}

const LANE_EDGE: Record<Heat, string> = {
  cold: "border-t-line-strong",
  hot: "border-t-accent",
  cool: "border-t-cool",
  dropped: "border-t-line",
};

export const Board: React.FC<BoardProps> = ({
  items,
  allItems,
  workflow,
  selectedItemId,
  canEdit,
  onAddReview,
  onShowList,
  ...actions
}) => {
  const [dragged, setDragged] = useState<WorkItem | null>(null);
  const [overStateId, setOverStateId] = useState<string | null>(null);
  const { states } = workflow;
  const beforeReview = onAddReview ? stateBeforeReview(states) : null;
  const targets = dragged ? nextStates(dragged, workflow) : [];
  const titles = new Map(allItems.map(({ id, title }) => [id, title]));
  const sorted = sortByUrgency(items);
  const readyToFinish = finishedInside(allItems, states);
  const lanes = states.filter((state) => heatOf(state) !== "dropped");
  const droppedCount = items.filter(
    (item) =>
      states.some(({ id }) => id === item.workflowStateId) &&
      !lanes.some(({ id }) => id === item.workflowStateId),
  ).length;

  const endDrag = (): void => {
    setDragged(null);
    setOverStateId(null);
  };

  return (
    <>
    {/* On a phone one lane at a time, with the edge of the next one showing. */}
    <div className="flex min-h-0 flex-1 snap-x snap-mandatory gap-3 overflow-x-auto scroll-px-4 px-4 pb-4 md:snap-none md:px-6">
      {lanes.map((state) => {
        const laneItems = sorted.filter((item) => item.workflowStateId === state.id);
        const isTarget = targets.some(({ id }) => id === state.id);
        const isHome = dragged?.workflowStateId === state.id;

        return (
          <section
            key={state.id}
            aria-label={state.name}
            onDragOver={(event) => {
              if (!isTarget) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = "move";
              setOverStateId(state.id);
            }}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                setOverStateId(null);
              }
            }}
            onDrop={(event) => {
              event.preventDefault();
              if (dragged && isTarget) actions.onMove(dragged, state);
              endDrag();
            }}
            className={`relative flex w-[min(82vw,320px)] shrink-0 snap-start flex-col rounded-md border-t-2 bg-surface transition-opacity md:w-auto md:min-w-[264px] md:flex-1 ${LANE_EDGE[heatOf(state)]} ${
              dragged && !isTarget && !isHome ? "opacity-40" : ""
            } ${overStateId === state.id ? "outline outline-2 -outline-offset-2 outline-accent" : ""}`}
          >
            <h2 className="flex h-11 shrink-0 items-center gap-2 px-3 text-sm font-semibold">
              <StateMark state={state} states={states} />
              <span className="truncate">{state.name}</span>
              <span className="font-normal tabular-nums text-ink-muted">
                {laneItems.length}
              </span>
            </h2>
            {state.id === beforeReview?.id && (
              <div className="absolute right-1 top-0 flex h-11 items-center">
                <Menu
                  label={`More about ${state.name}`}
                  align="end"
                  trigger={<MoreHorizontal className="h-4 w-4" aria-hidden="true" />}
                  className={BUTTON_ICON}
                >
                  <MenuItem icon={Plus} onSelect={() => onAddReview?.()}>
                    Add an In Review column…
                  </MenuItem>
                </Menu>
              </div>
            )}

            <ul className="min-h-0 flex-1 space-y-2 overflow-y-auto px-2 pb-2">
              {laneItems.map((item) => (
                <Card
                  key={item.id}
                  item={item}
                  waitsFor={blockedBy(item, allItems, states)}
                  isFinishedInside={readyToFinish.has(item.id)}
                  parentTitle={item.parentId ? titles.get(item.parentId) : undefined}
                  targets={canEdit ? nextStates(item, workflow) : []}
                  states={states}
                  isSelected={item.id === selectedItemId}
                  isDone={heatOf(state) === "cool" || heatOf(state) === "dropped"}
                  isDragged={dragged?.id === item.id}
                  canEdit={canEdit}
                  onDragStart={() => setDragged(item)}
                  onDragEnd={endDrag}
                  {...actions}
                />
              ))}
              {laneItems.length === 0 && (
                <li className="px-1 py-2 text-[13px] text-ink-muted">Nothing here.</li>
              )}
            </ul>
          </section>
        );
      })}
    </div>
    {droppedCount > 0 && (
      <p className="shrink-0 px-4 pb-3 text-[13px] text-ink-muted md:px-6">
        {droppedCount} won't be done.{" "}
        <button
          type="button"
          onClick={onShowList}
          className="min-h-8 underline underline-offset-2 hover:text-ink md:min-h-0"
        >
          See the list
        </button>
      </p>
    )}
    </>
  );
};

interface CardProps extends ItemActions {
  item: WorkItem;
  /** The keys of what it still waits for. */
  waitsFor: string[];
  /** Still open, with nothing left to do in it. */
  isFinishedInside: boolean;
  parentTitle: string | undefined;
  targets: WorkflowState[];
  states: readonly WorkflowState[];
  isSelected: boolean;
  isDone: boolean;
  isDragged: boolean;
  canEdit: boolean;
  onDragStart: () => void;
  onDragEnd: () => void;
}

const Card: React.FC<CardProps> = ({
  item,
  waitsFor,
  isFinishedInside,
  parentTitle,
  targets,
  states,
  isSelected,
  isDone,
  isDragged,
  canEdit,
  onDragStart,
  onDragEnd,
  hrefOf,
  onOpen,
  onMove,
  onDelete,
  onDrop,
}) => {
  const { membersById } = usePeople();
  const assignee = membersById.get(item.assigneeUserId ?? "");

  return (
    <li
      draggable={targets.length > 0}
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", item.title);
        onDragStart();
      }}
      onDragEnd={onDragEnd}
      className={`group relative rounded border bg-card p-3 transition-colors ${
        isSelected ? "border-accent" : "border-line hover:border-line-strong"
      } ${isDragged ? "opacity-50" : ""} ${targets.length > 0 ? "md:cursor-grab md:active:cursor-grabbing" : ""}`}
    >
      {parentTitle && (
        <p className="mb-1 truncate pr-8 text-xs text-ink-muted">{parentTitle}</p>
      )}
      <ItemLink
        item={item}
        href={hrefOf(item)}
        onOpen={onOpen}
        className={`block break-words text-sm font-medium leading-snug ${
          parentTitle ? "" : "pr-7"
        } ${isDone ? "text-ink-secondary" : "text-ink"}`}
      />

      <div className="mt-3 flex min-h-6 items-center gap-x-3">
        <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          <TypeMark type={item.type} />
          <ItemKey itemKey={item.key} className="relative" />
          <NextMark isNext={Boolean(item.nextSince)} />
          {/* Medium is what everything starts as, so it says nothing. */}
          {(item.priority ?? "MEDIUM") !== "MEDIUM" && (
            <PriorityMark priority={item.priority} />
          )}
          {!isDone && <DueMark dueDate={item.dueDate} />}
          <BlockedMark by={waitsFor} />
          <FinishedInsideMark isFinished={isFinishedInside} />
          {item.storyPoints != null && (
            <span className="text-xs tabular-nums text-ink-muted">
              {item.storyPoints} {item.storyPoints === 1 ? "pt" : "pts"}
            </span>
          )}
        </span>
        {assignee && (
          <Avatar
            name={assignee.user.displayName}
            tone={assignee.userId}
            className="ml-auto"
          />
        )}
      </div>

      {canEdit && (
        // Hover shows this on a mouse; a touch screen has no hover, so there it is always shown.
        <Menu
          label={`Actions for ${item.title}`}
          align="end"
          trigger={<MoreHorizontal className="h-4 w-4" aria-hidden="true" />}
          className="absolute right-1 top-1 inline-flex h-9 w-9 items-center justify-center rounded text-ink-muted opacity-0 transition-opacity hover:bg-hover hover:text-ink focus-visible:opacity-100 group-hover:opacity-100 aria-expanded:opacity-100 md:h-7 md:w-7 [@media(hover:none)]:opacity-100"
        >
          {targets.length > 0 && <MenuHeading>Move to</MenuHeading>}
          {targets.map((target) => (
            <MenuItem
              key={target.id}
              mark={<StateMark state={target} states={states} />}
              onSelect={() => onMove(item, target)}
            >
              {target.name}
            </MenuItem>
          ))}
          {targets.length > 0 && <MenuLine />}
          <MenuItem icon={ArrowRight} onSelect={() => onOpen(item)}>
            Open
          </MenuItem>
          {!isDone && (
            <MenuItem icon={Ban} onSelect={() => onDrop(item)}>
              Won't do…
            </MenuItem>
          )}
          <MenuItem icon={Trash2} tone="danger" onSelect={() => onDelete(item)}>
            Delete…
          </MenuItem>
        </Menu>
      )}
    </li>
  );
};
