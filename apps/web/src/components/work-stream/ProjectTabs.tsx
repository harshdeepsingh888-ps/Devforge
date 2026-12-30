import React from "react";

import { RouteLink } from "../../context/NavigateContext";
import type { ProjectView } from "../../services/project-look";

const VIEWS: { view: ProjectView; label: string }[] = [
  { view: "BOARD", label: "Board" },
  { view: "LIST", label: "List" },
  { view: "IDEAS", label: "Ideas" },
];

const tab = (isOn: boolean): string =>
  `flex items-center border-b-2 px-0.5 transition-colors ${
    isOn
      ? "border-ink font-semibold text-ink"
      : "border-transparent text-ink-muted hover:text-ink"
  }`;

/** The ways to look at a project. Its status has an address of its own. */
export const ProjectTabs: React.FC<{
  workspaceId: string;
  projectId: string;
  /** Null on the status page. */
  view: ProjectView | null;
  onView?: (view: ProjectView) => void;
}> = ({ workspaceId, projectId, view, onView }) => (
  <nav aria-label="Project" className="flex gap-4 self-stretch text-sm">
    {onView ? (
      VIEWS.map((option) => (
        <button
          key={option.view}
          type="button"
          onClick={() => onView(option.view)}
          aria-pressed={view === option.view}
          className={tab(view === option.view)}
        >
          {option.label}
        </button>
      ))
    ) : (
      <RouteLink to={{ kind: "project", workspaceId, projectId }} className={tab(false)}>
        Board
      </RouteLink>
    )}
    <RouteLink
      to={{ kind: "project-standing", workspaceId, projectId }}
      isCurrent={view === null}
      className={tab(view === null)}
    >
      Status
    </RouteLink>
  </nav>
);
