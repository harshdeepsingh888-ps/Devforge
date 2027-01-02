import React from "react";
import { Plus } from "lucide-react";

import { api } from "../../api/api";
import { RouteLink } from "../../context/NavigateContext";
import { usePeople } from "../../context/PeopleContext";
import { useLoad } from "../../hooks/useLoad";
import { useTitle } from "../../hooks/useTitle";
import { canPropose, formatDate, groupDecisions } from "../../services/decisions";
import { signature } from "../../services/standing";
import type { DecisionSummary, Project, Workspace } from "../../types/api.types";
import { BUTTON_PRIMARY, BUTTON_SECONDARY } from "../ui/controls";

/** The server sends no more than this many. */
const LIMIT = 200;

export const DecisionList: React.FC<{
  workspace: Workspace;
  projects: Project[];
}> = ({ workspace, projects }) => {
  const { data, error, reload } = useLoad(
    workspace.id,
    () => api.getDecisions(workspace.id),
    { isLive: true },
  );
  useTitle("Decisions");
  const mayPropose = canPropose(workspace.membership?.role);
  const hasButton = mayPropose && data !== null && data.length > 0;
  const newDecision = (
    <RouteLink
      to={{ kind: "new-decision", workspaceId: workspace.id }}
      className={BUTTON_PRIMARY}
    >
      <Plus className="h-4 w-4" strokeWidth={2.5} aria-hidden="true" />
      New decision
    </RouteLink>
  );

  return (
    <>
      <header
        className={`${hasButton ? "flex" : "hidden md:flex"} min-h-14 shrink-0 items-center justify-end gap-4 border-b border-line px-4 md:justify-between md:px-6 md:pt-3`}
      >
        <h1 className="hidden font-display text-xl md:block">Decisions</h1>
        {hasButton && newDecision}
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-8 md:px-6">
        <div className="max-w-[880px]">
          {error ? (
            <div role="alert" className="pt-6">
              <p className="mb-4 text-ink-secondary">Decisions could not be loaded.</p>
              <button type="button" onClick={reload} className={BUTTON_SECONDARY}>
                Try again
              </button>
            </div>
          ) : !data ? (
            <p role="status" className="pt-6 text-ink-muted">
              Loading decisions…
            </p>
          ) : data.length === 0 ? (
            <div className="max-w-[60ch] pt-8">
              <h2 className="font-display text-2xl [text-wrap:balance]">
                No decisions written down yet
              </h2>
              <p className="mt-3 text-ink-secondary">
                Write one when a choice will be hard to undo, or when someone will ask
                about it in six months: what came up, what you chose, and what follows
                from it.
              </p>
              {mayPropose && <div className="mt-5">{newDecision}</div>}
            </div>
          ) : (
            <>
              {groupDecisions(data).map((group) => (
                <section key={group.status} aria-label={group.title}>
                  <h2 className="pb-2 pt-7 font-semibold">
                    {group.title}{" "}
                    <span className="font-normal tabular-nums text-ink-muted">
                      {group.decisions.length}
                    </span>
                  </h2>
                  <ul className="border-b border-line">
                    {group.decisions.map((decision) => (
                      <DecisionRow
                        key={decision.id}
                        decision={decision}
                        workspaceId={workspace.id}
                        projects={projects}
                      />
                    ))}
                  </ul>
                </section>
              ))}
              {data.length >= LIMIT && (
                <p className="mt-3 text-[13px] text-ink-muted">
                  The newest {LIMIT} decisions are listed.
                </p>
              )}
            </>
          )}
        </div>
      </div>
    </>
  );
};

const DecisionRow: React.FC<{
  decision: DecisionSummary;
  workspaceId: string;
  projects: Project[];
}> = ({ decision, workspaceId, projects }) => {
  const { membersById } = usePeople();
  const project = projects.find(({ id }) => id === decision.projectId);
  const name = membersById.get(decision.createdByUserId)?.user.displayName;
  const author = name && signature({ ...decision, by: name });

  return (
    <li className="relative border-t border-line transition-colors hover:bg-hover">
      <div className="px-2 py-3">
        <RouteLink
          to={{ kind: "decision", workspaceId, decisionId: decision.id }}
          className="font-medium [overflow-wrap:anywhere] after:absolute after:inset-0 after:rounded focus-visible:outline-none focus-visible:after:outline focus-visible:after:outline-2 focus-visible:after:outline-focus"
        >
          {decision.title}
        </RouteLink>
        <p className="mt-0.5 text-[13px] text-ink-muted">
          {[project?.name ?? "Whole workspace", author, formatDate(decision.createdAt)]
            .filter(Boolean)
            .join(", ")}
        </p>
      </div>
    </li>
  );
};
