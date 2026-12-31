import React, { useEffect, useRef } from "react";
import { ChevronDown, Plus, Search, User } from "lucide-react";

import { usePeople } from "../../context/PeopleContext";
import {
  NO_FILTERS,
  UNASSIGNED,
  isFiltering,
  progressOf,
  toggled,
  type ItemFilters,
} from "../../services/board";
import { priorityLabel, typeLabel } from "../../services/labels";
import type { ProjectView } from "../../services/project-look";
import type {
  WorkItem,
  WorkItemPriority,
  WorkItemType,
  WorkflowState,
} from "../../types/api.types";
import { Avatar } from "../ui/Avatar";
import { Menu, MenuCheck } from "../ui/Menu";
import { BUTTON_PRIMARY, BUTTON_QUIET } from "../ui/controls";
import { ProjectTabs } from "./ProjectTabs";

const TYPES: WorkItemType[] = ["EPIC", "FEATURE", "TASK", "BUG"];
const PRIORITIES: WorkItemPriority[] = ["URGENT", "HIGH", "MEDIUM", "LOW"];

interface ProjectHeaderProps {
  workspaceId: string;
  projectId: string;
  name: string;
  items: WorkItem[];
  /** How many this view shows, and how many it would without search and filters. */
  shownCount: number;
  totalCount: number;
  states: readonly WorkflowState[];
  view: ProjectView;
  onView: (view: ProjectView) => void;
  filters: ItemFilters;
  onFilters: (filters: ItemFilters) => void;
  canCreate: boolean;
  onCreate: () => void;
}

export const ProjectHeader: React.FC<ProjectHeaderProps> = ({
  workspaceId,
  projectId,
  name,
  items,
  shownCount,
  totalCount,
  states,
  view,
  onView,
  filters,
  onFilters,
  canCreate,
  onCreate,
}) => {
  const { members } = usePeople();
  const searchRef = useRef<HTMLInputElement>(null);
  const progress = progressOf(items, states);
  const isFiltered = isFiltering(filters);

  // Only people who have something here; anyone else would filter to nothing.
  const assigned = new Set(items.map((item) => item.assigneeUserId ?? UNASSIGNED));
  const people = members.filter(({ userId }) => assigned.has(userId));
  const isNobodyOn = filters.assignees.includes(UNASSIGNED);
  const hasUnassigned = assigned.has(UNASSIGNED) || isNobodyOn;

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement;
      if (
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        target.closest("input, textarea, select, [role=menu], dialog")
      ) {
        return;
      }
      if (event.key === "/") {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  return (
    <header className="project-header shrink-0 px-4 md:px-6">
      <div className="flex min-h-14 items-center gap-x-6 gap-y-2 pt-2 md:pt-3">
        <h1 className="hidden min-w-0 truncate font-display text-xl md:block">{name}</h1>

        <ProjectTabs
          workspaceId={workspaceId}
          projectId={projectId}
          view={view}
          onView={onView}
        />

        {progress.total > 0 && (
          <div className="project-progress ml-auto shrink-0 items-center gap-3 text-[13px] text-ink-muted">
            {/* The project as one bar of metal: finished, being worked, still cold. */}
            <span aria-hidden="true" className="flex h-1.5 w-36 gap-0.5">
              <span className="bg-cool" style={{ flexGrow: progress.cool }} />
              <span className="bg-accent" style={{ flexGrow: progress.hot }} />
              <span className="bg-line-strong/60" style={{ flexGrow: progress.cold }} />
            </span>
            <span className="tabular-nums">
              {progress.cool} of {progress.total} done
            </span>
          </div>
        )}

        {canCreate && (
          <button
            type="button"
            onClick={onCreate}
            title="New item (C)"
            className={`${BUTTON_PRIMARY} project-create ml-auto`}
          >
            <Plus className="h-4 w-4" strokeWidth={2.5} aria-hidden="true" />
            New item
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-2 border-t border-line py-2.5">
        <label className="relative w-full sm:w-60">
          <span className="sr-only">Search this project</span>
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
            aria-hidden="true"
          />
          <input
            ref={searchRef}
            type="search"
            value={filters.text}
            onChange={(event) => onFilters({ ...filters, text: event.target.value })}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                // Clears the search and nothing else; an open item stays open.
                event.nativeEvent.stopImmediatePropagation();
                onFilters({ ...filters, text: "" });
                event.currentTarget.blur();
              }
            }}
            placeholder="Search"
            title="Search (/)"
            className="field h-10 py-0 pl-8 md:h-8"
          />
        </label>

        {(people.length > 0 || isNobodyOn) && (
          <div role="group" aria-label="Assignee" className="flex items-center px-2">
            {people.map(({ userId, user }) => {
              const isOn = filters.assignees.includes(userId);
              return (
                <button
                  key={userId}
                  type="button"
                  aria-pressed={isOn}
                  onClick={() =>
                    onFilters({ ...filters, assignees: toggled(filters.assignees, userId) })
                  }
                  className={`-ml-1 rounded-full transition-opacity first:ml-0 hover:opacity-100 ${
                    isOn ? "relative z-10 outline outline-2 outline-accent" : ""
                  } ${filters.assignees.length > 0 && !isOn ? "opacity-45" : ""}`}
                >
                  <Avatar
                    name={user.displayName}
                    tone={userId}
                    className="h-8 w-8 md:h-7 md:w-7"
                  />
                </button>
              );
            })}
            {hasUnassigned && (
              <button
                type="button"
                aria-label="Nobody"
                title="Nobody"
                aria-pressed={isNobodyOn}
                onClick={() =>
                  onFilters({ ...filters, assignees: toggled(filters.assignees, UNASSIGNED) })
                }
                className={`-ml-1 grid h-8 w-8 place-items-center rounded-full border border-dashed border-line-strong bg-page text-ink-muted transition-opacity first:ml-0 hover:opacity-100 md:h-7 md:w-7 ${
                  isNobodyOn ? "relative z-10 outline outline-2 outline-accent" : ""
                } ${filters.assignees.length > 0 && !isNobodyOn ? "opacity-45" : ""}`}
              >
                <User className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        )}

        <FilterMenu
          label="Type"
          options={TYPES}
          chosen={filters.types}
          labelOf={typeLabel}
          onChange={(types) => onFilters({ ...filters, types })}
        />
        <FilterMenu
          label="Priority"
          options={PRIORITIES}
          chosen={filters.priorities}
          labelOf={priorityLabel}
          onChange={(priorities) => onFilters({ ...filters, priorities })}
        />

        {isFiltered && (
          <>
            <button
              type="button"
              onClick={() => onFilters(NO_FILTERS)}
              className={BUTTON_QUIET}
            >
              Clear
            </button>
            <span role="status" className="text-[13px] tabular-nums text-ink-muted">
              {shownCount} of {totalCount} shown
            </span>
          </>
        )}
      </div>
    </header>
  );
};

const FilterMenu = <T extends string>({
  label,
  options,
  chosen,
  labelOf,
  onChange,
}: {
  label: string;
  options: readonly T[];
  chosen: readonly T[];
  labelOf: (value: T) => string;
  onChange: (chosen: T[]) => void;
}): React.ReactElement => (
  <Menu
    trigger={
      <>
        {chosen.length === 0 ? (
          label
        ) : (
          <span className="text-accent">{chosen.map(labelOf).join(", ")}</span>
        )}
        <ChevronDown className="h-3.5 w-3.5 text-ink-muted" aria-hidden="true" />
      </>
    }
    className={BUTTON_QUIET}
  >
    {options.map((option) => (
      <MenuCheck
        key={option}
        checked={chosen.includes(option)}
        onSelect={() => onChange(toggled(chosen, option))}
      >
        {labelOf(option)}
      </MenuCheck>
    ))}
  </Menu>
);
