import React from "react";

import { api } from "../api/api";
import { DecisionForm } from "../components/decisions/DecisionForm";
import { DecisionList } from "../components/decisions/DecisionList";
import { DecisionView } from "../components/decisions/DecisionView";
import { useNavigate } from "../context/NavigateContext";
import { useTitle } from "../hooks/useTitle";
import { canPropose, draftKey } from "../services/decisions";
import type { AppRoute } from "../services/routes";
import type { Project, Workspace } from "../types/api.types";

export type DecisionRoute = Extract<
  AppRoute,
  { kind: "decisions" | "new-decision" | "decision" }
>;

interface DecisionsProps {
  route: DecisionRoute;
  workspace: Workspace;
  projects: Project[];
}

/** Why things are the way they are: the list, one decision, or writing one. */
export const Decisions: React.FC<DecisionsProps> = ({ route, workspace, projects }) => (
  <main className="flex min-h-0 min-w-0 flex-1 flex-col">
    {route.kind === "decision" ? (
      <DecisionView
        key={route.decisionId}
        workspace={workspace}
        projects={projects}
        decisionId={route.decisionId}
      />
    ) : route.kind === "new-decision" && canPropose(workspace.membership?.role) ? (
      <NewDecision workspace={workspace} projects={projects} />
    ) : (
      <DecisionList workspace={workspace} projects={projects} />
    )}
  </main>
);

const NewDecision: React.FC<Omit<DecisionsProps, "route">> = ({ workspace, projects }) => {
  const navigate = useNavigate();
  useTitle("New decision");

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-12 pt-6 md:px-6 md:pt-8">
      <div className="max-w-[720px]">
        <h1 className="font-display text-2xl">New decision</h1>
        <p className="mb-7 mt-2 max-w-[60ch] text-ink-secondary">
          It starts as a proposal you can still edit. Once an admin or owner accepts or
          rejects it, the text is locked.
        </p>
        <DecisionForm
          draftKey={draftKey(workspace, "new")}
          projects={projects.filter((project) => project.status !== "ARCHIVED")}
          submitLabel="Propose"
          onSubmit={async (text, projectId) => {
            const { id } = await api.createDecision(workspace.id, { ...text, projectId });
            // Back should lead to the list, not to an empty form.
            navigate(
              { kind: "decision", workspaceId: workspace.id, decisionId: id },
              { replace: true },
            );
          }}
          onCancel={() =>
            navigate({ kind: "decisions", workspaceId: workspace.id }, { replace: true })
          }
        />
      </div>
    </div>
  );
};
