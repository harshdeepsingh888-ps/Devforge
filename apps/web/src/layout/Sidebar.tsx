import React, { useEffect, useRef, useState } from "react";
import {
  Archive,
  ArchiveRestore,
  ChevronRight,
  KanbanSquare,
  MoreHorizontal,
  Pin,
  PinOff,
  Plus,
  Trash2,
  ArrowLeftRight,
} from "lucide-react";
import { Brand } from "../components/Brand";
import { api } from "../api/api";
import type { Project, Workspace } from "../types/api.types";

interface SidebarProps {
  workspace: Workspace;
  projects: Project[];
  activeProject: Project | null;
  onSelectProject: (project: Project) => void;
  onProjectCreated: (project: Project) => void;
  onProjectUpdated: (project: Project) => void;
  onProjectDeleted: (projectId: string) => void;
  onSwitchWorkspace: () => void;
}

const PINNED_STORAGE_KEY_PREFIX = "devforge_pinned_";

const MENU_ITEM =
  "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm font-medium text-ink transition duration-150 hover:bg-hover active:bg-subtle";
const MENU_ITEM_DANGER =
  "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm font-medium text-rose-600 transition duration-150 hover:bg-rose-50 hover:text-rose-700 active:bg-rose-100 dark:text-rose-400 dark:hover:bg-rose-500/10 dark:hover:text-rose-300";

function getStoredPinnedIds(workspaceId: string): string[] {
  try {
    const raw = localStorage.getItem(`${PINNED_STORAGE_KEY_PREFIX}${workspaceId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function storePinnedIds(workspaceId: string, ids: string[]): void {
  try {
    localStorage.setItem(
      `${PINNED_STORAGE_KEY_PREFIX}${workspaceId}`,
      JSON.stringify(ids),
    );
  } catch (err) {
    console.error("Failed to save pinned projects:", err);
  }
}

export const Sidebar: React.FC<SidebarProps> = ({
  workspace,
  projects,
  activeProject,
  onSelectProject,
  onProjectCreated,
  onProjectUpdated,
  onProjectDeleted,
  onSwitchWorkspace,
}) => {
  const [isCreatingProject, setIsCreatingProject] = useState(false);
  const [newProjectName, setNewProjectName] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Pin state per workspace
  const [pinnedIds, setPinnedIds] = useState<string[]>(() =>
    getStoredPinnedIds(workspace.id),
  );

  // Archived section toggle
  const [isArchivedExpanded, setIsArchivedExpanded] = useState(false);

  // Action menu state
  const [openMenuProjectId, setOpenMenuProjectId] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  // Deletion modal state
  const [projectToDelete, setProjectToDelete] = useState<Project | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Sync pinned IDs when workspace changes or clean up stale IDs
  useEffect(() => {
    const stored = getStoredPinnedIds(workspace.id);
    const validIds = stored.filter((id) =>
      projects.some((p) => p.id === id),
    );
    setPinnedIds(validIds);
    if (validIds.length !== stored.length) {
      storePinnedIds(workspace.id, validIds);
    }
  }, [workspace.id, projects]);

  // Close project action menu on outside click or Escape
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpenMenuProjectId(null);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpenMenuProjectId(null);
        if (!isDeleting) {
          setProjectToDelete(null);
        }
      }
    };

    if (openMenuProjectId || projectToDelete) {
      document.addEventListener("mousedown", handleOutsideClick);
      document.addEventListener("keydown", handleKeyDown);
    }
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [openMenuProjectId, projectToDelete, isDeleting]);

  const handleTogglePin = (projectId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setOpenMenuProjectId(null);

    setPinnedIds((prev) => {
      const next = prev.includes(projectId)
        ? prev.filter((id) => id !== projectId)
        : [...prev, projectId];
      storePinnedIds(workspace.id, next);
      return next;
    });
  };

  const handleArchiveProject = async (project: Project, e: React.MouseEvent) => {
    e.stopPropagation();
    setOpenMenuProjectId(null);

    try {
      const updated = await api.archiveProject(workspace.id, project.id);
      onProjectUpdated(updated);
    } catch (err) {
      console.error("Failed to archive project:", err);
    }
  };

  const handleRestoreProject = async (project: Project, e: React.MouseEvent) => {
    e.stopPropagation();
    setOpenMenuProjectId(null);

    try {
      const updated = await api.restoreProject(workspace.id, project.id);
      onProjectUpdated(updated);
    } catch (err) {
      console.error("Failed to restore project:", err);
    }
  };

  const handleOpenDeleteModal = (project: Project, e: React.MouseEvent) => {
    e.stopPropagation();
    setOpenMenuProjectId(null);
    setDeleteError(null);
    setProjectToDelete(project);
  };

  const handleConfirmDelete = async () => {
    if (!projectToDelete || isDeleting) return;

    setIsDeleting(true);
    setDeleteError(null);

    try {
      await api.deleteProject(workspace.id, projectToDelete.id);

      // Clean up pinned state if pinned
      setPinnedIds((prev) => {
        const next = prev.filter((id) => id !== projectToDelete.id);
        storePinnedIds(workspace.id, next);
        return next;
      });

      const deletedId = projectToDelete.id;
      setProjectToDelete(null);
      onProjectDeleted(deletedId);
    } catch (err) {
      console.error("Failed to delete project:", err);
      setDeleteError(
        err instanceof Error ? err.message : "Failed to delete project.",
      );
    } finally {
      setIsDeleting(false);
    }
  };

  const handleCreateProject = async (
    event: React.FormEvent<HTMLFormElement>,
  ) => {
    event.preventDefault();

    const name = newProjectName.trim();
    if (!name || isSubmitting) return;

    setIsSubmitting(true);
    setCreateError(null);

    try {
      const created = await api.createProject(workspace.id, name);
      setNewProjectName("");
      setIsCreatingProject(false);
      onProjectCreated(created);
    } catch (err) {
      console.error("Failed to create project from sidebar:", err);
      setCreateError(
        err instanceof Error ? err.message : "Failed to create project.",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  // Partition projects into active and archived
  const activeProjects = projects.filter((p) => p.status !== "ARCHIVED");
  const archivedProjects = projects.filter((p) => p.status === "ARCHIVED");

  // Sort active projects: pinned first
  const pinnedActiveProjects = activeProjects.filter((p) =>
    pinnedIds.includes(p.id),
  );
  const unpinnedActiveProjects = activeProjects.filter(
    (p) => !pinnedIds.includes(p.id),
  );
  const sortedActiveProjects = [
    ...pinnedActiveProjects,
    ...unpinnedActiveProjects,
  ];

  return (
    <aside className="flex h-full w-60 shrink-0 flex-col border-r border-line bg-surface text-sm font-sans select-none">
      {/* BRAND & ACTIVE WORKSPACE */}
      <div className="shrink-0 border-b border-line bg-card p-4">
        <Brand className="text-xl" />

        <div className="mt-3 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <span className="block text-xs text-ink-muted">Workspace</span>
            <span className="block truncate text-sm font-semibold text-ink">
              {workspace.name}
            </span>
          </div>
          <button
            type="button"
            onClick={onSwitchWorkspace}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-ink-muted transition duration-150 hover:bg-hover hover:text-ink active:bg-subtle"
            title="Switch workspace"
            aria-label="Switch workspace"
          >
            <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* CORE NAVIGATION */}
      <nav aria-label="Main" className="shrink-0 space-y-0.5 border-b border-line p-3">
        <div
          aria-current="page"
          className="flex items-center gap-2 rounded-lg bg-subtle px-2.5 py-2 text-sm font-semibold text-ink"
        >
          <KanbanSquare className="h-4 w-4 text-accent" aria-hidden="true" />
          Work stream
        </div>
      </nav>

      {/* PROJECTS SECTION */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3">
        <div>
          <div className="mb-1.5 flex items-center justify-between px-1">
            <span className="text-xs font-medium text-ink-muted">Projects</span>
            <button
              type="button"
              onClick={() => {
                setCreateError(null);
                setIsCreatingProject((prev) => !prev);
              }}
              className="inline-flex h-6 w-6 items-center justify-center rounded-md text-ink-muted transition duration-150 hover:bg-hover hover:text-ink active:bg-subtle"
              title="Create project"
              aria-label="Create project"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {/* INLINE CREATE PROJECT FORM */}
          {isCreatingProject && (
            <form
              onSubmit={handleCreateProject}
              className="mb-3 space-y-2 rounded-xl border border-line bg-card p-3 shadow-xs"
            >
              <input
                type="text"
                autoFocus
                value={newProjectName}
                onChange={(e) => {
                  setNewProjectName(e.target.value);
                  if (createError) setCreateError(null);
                }}
                placeholder="Project name"
                aria-label="Project name"
                disabled={isSubmitting}
                className="w-full rounded-lg border border-line bg-surface px-2.5 py-1.5 text-sm text-ink placeholder:text-ink-muted outline-none focus:border-focus focus:bg-input font-sans transition duration-150"
              />
              {createError && (
                <p className="text-xs font-medium text-rose-700 dark:text-rose-400">
                  {createError}
                </p>
              )}
              <div className="flex items-center justify-end gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setIsCreatingProject(false);
                    setNewProjectName("");
                    setCreateError(null);
                  }}
                  disabled={isSubmitting}
                  className="rounded-lg px-2.5 py-1 text-xs font-medium text-ink-secondary transition duration-150 hover:bg-hover hover:text-ink"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting || !newProjectName.trim()}
                  className="rounded-lg bg-accent px-3.5 py-1 text-xs font-semibold text-accent-fg transition duration-150 hover:bg-accent-hover active:scale-[0.98] disabled:opacity-40"
                >
                  {isSubmitting ? "Creating…" : "Create"}
                </button>
              </div>
            </form>
          )}

          {/* ACTIVE PROJECT LIST */}
          {activeProjects.length === 0 ? (
            <div className="px-1 py-4 text-center">
              <p className="text-sm text-ink-secondary">No active projects</p>
              <button
                type="button"
                onClick={() => {
                  setCreateError(null);
                  setIsCreatingProject(true);
                }}
                className="mt-2 text-sm font-semibold text-ink underline underline-offset-4 transition duration-150 hover:text-accent"
              >
                Create project
              </button>
            </div>
          ) : (
            <nav className="space-y-0.5">
              {sortedActiveProjects.map((project) => {
                const isActive = activeProject?.id === project.id;
                const isPinned = pinnedIds.includes(project.id);
                const isMenuOpen = openMenuProjectId === project.id;

                return (
                  <div
                    key={project.id}
                    className={[
                      "group relative flex items-center justify-between rounded-lg px-2.5 py-1.5 text-sm transition duration-150",
                      isActive
                        ? "bg-subtle font-semibold text-ink"
                        : "text-ink-secondary hover:bg-hover hover:text-ink font-normal",
                    ].join(" ")}
                  >
                    {/* PROJECT CLICK TARGET */}
                    <button
                      type="button"
                      onClick={() => onSelectProject(project)}
                      aria-current={isActive ? "page" : undefined}
                      className="flex min-w-0 flex-1 items-center gap-1.5 py-0.5 text-left"
                    >
                      {isPinned && (
                        <Pin
                          className="h-3 w-3 shrink-0 text-ink-muted"
                          aria-label="Pinned"
                        />
                      )}
                      <span className="block truncate font-sans">
                        {project.name}
                      </span>
                    </button>

                    {/* ACTION MENU TRIGGER */}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setOpenMenuProjectId((prev) =>
                          prev === project.id ? null : project.id,
                        );
                      }}
                      aria-label={`Actions for ${project.name}`}
                      aria-haspopup="true"
                      aria-expanded={isMenuOpen}
                      className={[
                        "ml-1.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-ink-muted transition hover:bg-line/50 hover:text-ink",
                        isMenuOpen
                          ? "bg-line/50 text-ink opacity-100"
                          : "opacity-0 focus-visible:opacity-100 group-hover:opacity-100",
                      ].join(" ")}
                      title="Project actions"
                    >
                      <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                    </button>

                    {/* PROJECT ACTION DROPDOWN */}
                    {isMenuOpen && (
                      <div
                        ref={menuRef}
                        className="absolute right-0 top-full z-50 mt-1 w-48 rounded-xl border border-line bg-card p-1.5 font-sans text-sm shadow-xl animate-in fade-in zoom-in-95 duration-100"
                      >
                        <button
                          type="button"
                          onClick={(e) => handleTogglePin(project.id, e)}
                          className={MENU_ITEM}
                        >
                          {isPinned ? (
                            <PinOff className="h-4 w-4 text-ink-muted" aria-hidden="true" />
                          ) : (
                            <Pin className="h-4 w-4 text-ink-muted" aria-hidden="true" />
                          )}
                          <span>{isPinned ? "Unpin project" : "Pin project"}</span>
                        </button>

                        <button
                          type="button"
                          onClick={(e) => handleArchiveProject(project, e)}
                          className={MENU_ITEM}
                        >
                          <Archive className="h-4 w-4 text-ink-muted" aria-hidden="true" />
                          <span>Archive project</span>
                        </button>

                        <div className="my-1 border-t border-line" />

                        <button
                          type="button"
                          onClick={(e) => handleOpenDeleteModal(project, e)}
                          className={MENU_ITEM_DANGER}
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                          <span>Delete project…</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </nav>
          )}
        </div>

        {/* ARCHIVED SECTION */}
        {archivedProjects.length > 0 && (
          <div className="border-t border-line pt-2">
            <button
              type="button"
              onClick={() => setIsArchivedExpanded((prev) => !prev)}
              aria-expanded={isArchivedExpanded}
              className="flex w-full items-center justify-between rounded-md px-1 py-1 text-xs font-medium text-ink-muted transition duration-150 hover:text-ink"
            >
              <div className="flex items-center gap-1">
                <ChevronRight
                  className={`h-3.5 w-3.5 transition-transform duration-150 ${
                    isArchivedExpanded ? "rotate-90" : ""
                  }`}
                  aria-hidden="true"
                />
                <span>Archived</span>
              </div>
              <span className="text-xs tabular-nums text-ink-muted">
                {archivedProjects.length}
              </span>
            </button>

            {isArchivedExpanded && (
              <div className="mt-1 space-y-0.5">
                {archivedProjects.map((project) => {
                  const isActive = activeProject?.id === project.id;
                  const isMenuOpen = openMenuProjectId === project.id;

                  return (
                    <div
                      key={project.id}
                      className={[
                        "group relative flex items-center justify-between rounded-lg px-2.5 py-1.5 text-sm transition duration-150",
                        isActive
                          ? "bg-subtle font-semibold text-ink"
                          : "text-ink-muted hover:bg-hover hover:text-ink font-normal",
                      ].join(" ")}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectProject(project)}
                        aria-current={isActive ? "page" : undefined}
                        className="flex min-w-0 flex-1 items-center gap-1.5 py-0.5 text-left"
                      >
                        <span className="block truncate font-sans">
                          {project.name}
                        </span>
                      </button>

                      {/* ACTION MENU TRIGGER */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setOpenMenuProjectId((prev) =>
                            prev === project.id ? null : project.id,
                          );
                        }}
                        aria-label={`Actions for ${project.name}`}
                        aria-haspopup="true"
                        aria-expanded={isMenuOpen}
                        className={[
                          "ml-1.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-ink-muted transition hover:bg-line/50 hover:text-ink",
                          isMenuOpen
                            ? "bg-line/50 text-ink opacity-100"
                            : "opacity-0 focus-visible:opacity-100 group-hover:opacity-100",
                        ].join(" ")}
                        title="Project actions"
                      >
                        <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                      </button>

                      {/* ARCHIVED PROJECT ACTION DROPDOWN */}
                      {isMenuOpen && (
                        <div
                          ref={menuRef}
                          className="absolute right-0 top-full z-50 mt-1 w-48 rounded-xl border border-line bg-card p-1.5 font-sans text-sm shadow-xl animate-in fade-in zoom-in-95 duration-100"
                        >
                          <button
                            type="button"
                            onClick={(e) => handleRestoreProject(project, e)}
                            className={MENU_ITEM}
                          >
                            <ArchiveRestore className="h-4 w-4 text-ink-muted" aria-hidden="true" />
                            <span>Restore project</span>
                          </button>

                          <div className="my-1 border-t border-line" />

                          <button
                            type="button"
                            onClick={(e) => handleOpenDeleteModal(project, e)}
                            className={MENU_ITEM_DANGER}
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                            <span>Delete project…</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* DESTRUCTIVE DELETION CONFIRMATION MODAL */}
      {projectToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-scrim backdrop-blur-xs p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-project-title"
            className="w-full max-w-md space-y-4 rounded-2xl border border-line bg-card p-6 shadow-2xl animate-in fade-in zoom-in-95 duration-150"
          >
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-400">
                <Trash2 className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <h3
                  id="delete-project-title"
                  className="font-sans text-base font-semibold text-ink"
                >
                  Delete project
                </h3>
                <p className="font-sans text-sm text-ink-secondary">
                  This cannot be undone.
                </p>
              </div>
            </div>

            <div className="space-y-3 font-sans text-sm text-ink">
              <p>
                Permanently delete{" "}
                <strong className="font-semibold text-ink">
                  {projectToDelete.name}
                </strong>
                ?
              </p>

              <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3 text-xs leading-relaxed text-rose-900 dark:border-rose-400/30 dark:bg-rose-500/10 dark:text-rose-200">
                All work items, workflows, technical specifications and
                pipelines in this project will be deleted with it.
              </div>

              {deleteError && (
                <div className="rounded-lg border border-rose-300 bg-rose-100 p-2.5 text-xs font-medium text-rose-800 dark:border-rose-400/40 dark:bg-rose-500/15 dark:text-rose-200">
                  {deleteError}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-line pt-3">
              <button
                type="button"
                onClick={() => {
                  if (!isDeleting) setProjectToDelete(null);
                }}
                disabled={isDeleting}
                className="rounded-full border border-line bg-card px-4 py-1.5 text-sm font-medium text-ink-secondary transition duration-150 hover:bg-hover hover:text-ink active:bg-subtle disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={isDeleting}
                className="rounded-full bg-rose-600 px-4 py-1.5 text-sm font-semibold text-white transition duration-150 hover:bg-rose-700 active:scale-[0.98] disabled:opacity-50"
              >
                {isDeleting ? "Deleting…" : "Delete project"}
              </button>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
};