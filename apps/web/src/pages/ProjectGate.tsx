import React from "react";

import { api } from "../api/api";
import { Gate } from "../components/Gate";
import { NameForm, OpenList } from "../components/NameForm";
import { BUTTON_QUIET } from "../components/ui/controls";
import type { Project, Workspace } from "../types/api.types";

interface ProjectGateProps {
  workspace: Workspace;
  projects: Project[];
  onSelectProject: (project: Project) => void;
  onProjectCreated: (project: Project) => void;
  onSwitchWorkspace: () => void;
}

export const ProjectGate: React.FC<ProjectGateProps> = ({
  workspace,
  projects,
  onSelectProject,
  onProjectCreated,
  onSwitchWorkspace,
}) => {
  const active = projects.filter((project) => project.status !== "ARCHIVED");
  const canCreate = workspace.membership?.role !== "VIEWER";
  const isEmpty = active.length === 0;

  return (
    <Gate
      title={workspace.name}
      intro={
        !isEmpty
          ? "Open a project to see its board."
          : canCreate
            ? "Work lives in projects, each with its own board. Name the first one."
            : "There is no project here yet. Someone who can edit has to make one."
      }
    >
      <div className="space-y-8">
        {!isEmpty && (
          <OpenList label="Projects" items={active} onOpen={onSelectProject} />
        )}
        {canCreate && (
          <NameForm
            label={isEmpty ? "Project name" : "New project"}
            placeholder="Checkout"
            submitLabel="Create"
            autoFocus={isEmpty}
            onSubmit={async (name) =>
              onProjectCreated(await api.createProject(workspace.id, name))
            }
          />
        )}
        <button
          type="button"
          onClick={onSwitchWorkspace}
          className={`${BUTTON_QUIET} -ml-2.5`}
        >
          All workspaces
        </button>
      </div>
    </Gate>
  );
};
