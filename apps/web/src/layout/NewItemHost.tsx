import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";

import { NewItemDialog } from "../components/work-stream/NewItemDialog";
import { NewItemProvider, type CreatedListener } from "../context/NewItemContext";
import { RouteLink } from "../context/NavigateContext";
import { useWaiting } from "../context/WaitingContext";
import { isIdea } from "../services/board";
import { lastProjectId, projectsForItems, rememberProject } from "../services/new-item-draft";
import type { Project, WorkItem, Workspace } from "../types/api.types";

/** Fields and menus keep their letters. */
const TAKES_LETTERS =
  "input, textarea, select, [contenteditable]:not([contenteditable=false]), [role=menu], dialog";

interface NewItemHostProps {
  workspace: Workspace;
  projects: Project[];
  activeProject: Project | null;
  children: (form: {
    /** Null for somebody who cannot add, or when no project takes anything. */
    open: (() => void) | null;
    /** Says what was created, on a screen that does not show it. */
    notice: React.ReactNode;
  }) => React.ReactNode;
}

/** The form for a new item, which the C key opens on every screen of a workspace. */
export const NewItemHost: React.FC<NewItemHostProps> = ({
  workspace,
  projects,
  activeProject,
  children,
}) => {
  const [form, setForm] = useState<{ parent: WorkItem | null } | null>(null);
  const [created, setCreated] = useState<{ item: WorkItem; screen: string } | null>(null);
  // Drawn again with every address, as the whole workspace is.
  const screen = window.location.pathname;
  const listeners = useRef(new Set<CreatedListener>());
  const { reload: reloadWaiting } = useWaiting();

  const takers = projectsForItems(projects);
  const canAdd = workspace.membership?.role !== "VIEWER" && takers.length > 0;

  const activeId = activeProject?.id;
  useEffect(() => {
    if (activeId) rememberProject(workspace, activeId);
  }, [workspace, activeId]);

  const open = useCallback((parent?: WorkItem) => setForm({ parent: parent ?? null }), []);
  const subscribe = useCallback((listener: CreatedListener) => {
    listeners.current.add(listener);
    return () => {
      listeners.current.delete(listener);
    };
  }, []);
  const context = useMemo(() => ({ open, subscribe }), [open, subscribe]);

  useEffect(() => {
    if (!canAdd) return;
    const openOnKey = (event: KeyboardEvent): void => {
      if (event.key !== "c" || event.repeat) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if ((event.target as HTMLElement).closest(TAKES_LETTERS)) return;
      if (document.querySelector("dialog[open]")) return;
      event.preventDefault();
      open();
    };
    window.addEventListener("keydown", openOnKey);
    return () => window.removeEventListener("keydown", openOnKey);
  }, [canAdd, open]);

  const handleCreated = (stored: WorkItem, projectId: string): void => {
    const item = { ...stored, projectId };
    setForm(null);
    rememberProject(workspace, projectId);
    reloadWaiting();
    const answers = [...listeners.current].map((listener) => listener(item));
    setCreated(answers.includes(true) ? null : { item, screen });
  };

  // It belongs to the screen it was said on.
  const said = created?.screen === screen ? created.item : null;
  const saidProject = projects.find(({ id }) => id === said?.projectId);

  return (
    <NewItemProvider value={context}>
      {children({
        open: canAdd ? () => open() : null,
        notice: (
          <div role="status">
            {said && saidProject && (
              <div className="flex items-center justify-between gap-3 border-b border-line bg-surface px-4 py-2 text-sm md:px-6">
                <p className="min-w-0 text-ink-secondary [overflow-wrap:anywhere]">
                  {isIdea(said) ? "Idea" : "Item"} created in {saidProject.name}:{" "}
                  <RouteLink
                    to={{
                      kind: "work-item",
                      workspaceId: workspace.id,
                      projectId: saidProject.id,
                      itemId: said.id,
                    }}
                    className="font-medium text-ink underline underline-offset-2"
                  >
                    {said.key} {said.title}
                  </RouteLink>
                </p>
                <button
                  type="button"
                  onClick={() => setCreated(null)}
                  aria-label="Dismiss"
                  className="-mr-2 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-ink-muted hover:bg-hover hover:text-ink"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
        ),
      })}

      {form && (
        <NewItemDialog
          workspace={workspace}
          projects={takers}
          suggestedIds={[activeId, lastProjectId(workspace)]}
          parent={form.parent}
          onClose={() => setForm(null)}
          onCreated={handleCreated}
        />
      )}
    </NewItemProvider>
  );
};
