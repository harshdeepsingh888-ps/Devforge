import React, { useId, useState } from "react";
import { X } from "lucide-react";

import { api } from "../../api/api";
import { RouteLink } from "../../context/NavigateContext";
import type { Decision, Project, WorkItem } from "../../types/api.types";
import {
  ALERT,
  BUTTON_ICON,
  BUTTON_PRIMARY,
  BUTTON_QUIET,
  BUTTON_SECONDARY,
  FIELD_LABEL,
} from "../ui/controls";

interface DecisionWorkProps {
  workspaceId: string;
  projects: Project[];
  decision: Decision;
  canLink: boolean;
  /** A link was made or taken back. */
  onChanged: () => void;
}

const messageOf = (err: unknown): string =>
  err instanceof Error ? err.message : "That did not work. Try again.";

/** The work items a decision explains. */
export const DecisionWork: React.FC<DecisionWorkProps> = ({
  workspaceId,
  projects,
  decision,
  canLink,
  onChanged,
}) => {
  const id = useId();
  const [choices, setChoices] = useState<{ project: Project; items: WorkItem[] }[] | null>(null);
  const [chosen, setChosen] = useState("");
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (work: () => Promise<void>): Promise<void> => {
    setIsBusy(true);
    setError(null);
    try {
      await work();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setIsBusy(false);
    }
  };

  // A decision for one project can only explain work in that project.
  const loadChoices = (): Promise<void> =>
    run(async () => {
      const from = projects.filter((project) =>
        decision.projectId ? project.id === decision.projectId : project.status !== "ARCHIVED",
      );
      setChoices(
        await Promise.all(
          from.map(async (project) => ({
            project,
            items: await api.getWorkItems(workspaceId, project.id),
          })),
        ),
      );
    });

  const linked = new Set(decision.workItems.map((item) => item.id));
  const open = (choices ?? [])
    .map(({ project, items }) => ({ project, items: items.filter((item) => !linked.has(item.id)) }))
    .filter(({ items }) => items.length > 0);

  return (
    <section className="mt-10 border-t border-line pt-6">
      <h2 className="font-semibold">Work it explains</h2>
      {decision.workItems.length === 0 ? (
        <p className="mt-1.5 text-ink-muted">No work items are linked to this decision.</p>
      ) : (
        <ul className="mt-2">
          {decision.workItems.map((item) => (
            <li key={item.id} className="flex items-center justify-between gap-3">
              <RouteLink
                to={{
                  kind: "work-item",
                  workspaceId,
                  projectId: item.projectId,
                  itemId: item.id,
                }}
                className="py-1.5 text-ink-secondary underline decoration-line-strong underline-offset-4 transition-colors [overflow-wrap:anywhere] hover:text-ink hover:decoration-ink"
              >
                {item.title}
              </RouteLink>
              {canLink && (
                <button
                  type="button"
                  aria-label={`Unlink ${item.title}`}
                  title="Unlink"
                  disabled={isBusy}
                  onClick={() =>
                    void run(async () => {
                      await api.unlinkDecision(workspaceId, decision.id, item.id);
                      onChanged();
                    })
                  }
                  className={BUTTON_ICON}
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {error && (
        <p role="alert" className={`${ALERT} mt-3`}>
          {error}
        </p>
      )}

      {canLink && !choices && (
        <button
          type="button"
          onClick={() => void loadChoices()}
          disabled={isBusy}
          className={`${BUTTON_SECONDARY} mt-4`}
        >
          Link a work item
        </button>
      )}
      {canLink && choices && open.length === 0 && (
        <p className="mt-4 text-ink-muted">There is no other work item to link.</p>
      )}
      {canLink && open.length > 0 && (
        <form
          className="mt-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!chosen) return;
            void run(async () => {
              await api.linkDecision(workspaceId, decision.id, chosen);
              setChosen("");
              setChoices(null);
              onChanged();
            });
          }}
        >
          <label htmlFor={`${id}-item`} className={FIELD_LABEL}>
            Work item
          </label>
          <div className="flex flex-wrap gap-2">
            <select
              id={`${id}-item`}
              autoFocus
              value={chosen}
              onChange={(event) => setChosen(event.target.value)}
              disabled={isBusy}
              className="field sm:w-96"
            >
              <option value="">Choose one</option>
              {open.map(({ project, items }) => (
                <optgroup key={project.id} label={project.name}>
                  {items.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.title}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            <button type="submit" disabled={isBusy || !chosen} className={BUTTON_PRIMARY}>
              Link
            </button>
            <button
              type="button"
              onClick={() => {
                setChoices(null);
                setChosen("");
              }}
              className={BUTTON_QUIET}
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </section>
  );
};
