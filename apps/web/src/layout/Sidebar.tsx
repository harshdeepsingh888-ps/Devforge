import React, { useEffect, useState } from "react";
import {
  Archive,
  ArchiveRestore,
  ChevronRight,
  ChevronsUpDown,
  CircleUserRound,
  Diamond,
  FolderGit2,
  Layers,
  LayoutGrid,
  LogOut,
  MoreHorizontal,
  Pencil,
  Pin,
  PinOff,
  Plug,
  Plus,
  Rocket,
  Search,
  Trash2,
  UserRound,
  Users,
  type LucideIcon,
} from "lucide-react";

import { api } from "../api/api";
import { BrandMark } from "../components/Brand";
import { Avatar } from "../components/ui/Avatar";
import { Dialog } from "../components/ui/Dialog";
import {
  Menu,
  MenuCheck,
  MenuHeading,
  MenuItem,
  MenuLine,
} from "../components/ui/Menu";
import {
  ALERT,
  BUTTON_DANGER,
  BUTTON_PRIMARY,
  BUTTON_QUIET,
  BUTTON_SECONDARY,
} from "../components/ui/controls";
import { useNavigate } from "../context/NavigateContext";
import { usePeople } from "../context/PeopleContext";
import { useWaiting } from "../context/WaitingContext";
import { useTheme } from "../context/ThemeContext";
import { roleLabel } from "../services/labels";
import { IS_MAC } from "../services/search";
import type { ThemeMode } from "../services/theme";
import type { Project, Workspace } from "../types/api.types";

/** The screens that belong to the workspace and not to one project. */
export type WorkspaceSection =
  | "search"
  | "overview"
  | "my-work"
  | "delivery"
  | "decisions"
  | "github"
  | "claude";

export const SECTION_NAMES: Record<WorkspaceSection, string> = {
  search: "Search",
  overview: "Overview",
  "my-work": "My work",
  delivery: "Delivery",
  decisions: "Decisions",
  github: "GitHub",
  claude: "Claude",
};

const SECTIONS: { section: WorkspaceSection; icon: LucideIcon }[] = [
  { section: "search", icon: Search },
  { section: "overview", icon: Layers },
  { section: "my-work", icon: CircleUserRound },
  { section: "decisions", icon: Diamond },
  { section: "delivery", icon: Rocket },
  { section: "github", icon: FolderGit2 },
  { section: "claude", icon: Plug },
];

interface SidebarProps {
  workspace: Workspace;
  workspaces: Workspace[];
  projects: Project[];
  /** Null on a screen that belongs to no project. */
  activeProject: Project | null;
  onSelectWorkspace: (workspace: Workspace) => void;
  onSelectProject: (project: Project) => void;
  onProjectCreated: (project: Project) => void;
  onProjectUpdated: (project: Project) => void;
  onProjectDeleted: (projectId: string) => void;
  openSection: WorkspaceSection | null;
  onSwitchWorkspace: () => void;
  onOpenMembers: () => void;
  onOpenAccount: () => void;
  onLogout: () => void | Promise<void>;
  /** Called when something here changes the main area, to close the phone drawer. */
  onNavigate: () => void;
  /** Null for somebody who cannot add an item. */
  onNewItem: (() => void) | null;
}

const PINNED_STORAGE_KEY_PREFIX = "devforge_pinned_";

const THEMES: { mode: ThemeMode; label: string }[] = [
  { mode: "DARK", label: "Dark" },
  { mode: "LIGHT", label: "Light" },
  { mode: "AUTO", label: "Light by day, dark by night" },
];

function getStoredPinnedIds(workspaceId: string): string[] {
  try {
    const raw = localStorage.getItem(`${PINNED_STORAGE_KEY_PREFIX}${workspaceId}`);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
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

const messageOf = (err: unknown, fallback: string): string =>
  err instanceof Error ? err.message : fallback;

export const Sidebar: React.FC<SidebarProps> = ({
  workspace,
  workspaces,
  projects,
  activeProject,
  onSelectWorkspace,
  onSelectProject,
  onProjectCreated,
  onProjectUpdated,
  onProjectDeleted,
  openSection,
  onSwitchWorkspace,
  onOpenMembers,
  onOpenAccount,
  onLogout,
  onNavigate,
  onNewItem,
}) => {
  const { members, membersById } = usePeople();
  const { mode, setMode } = useTheme();
  const navigate = useNavigate();
  const { count: waitingCount } = useWaiting();
  const [isCreating, setIsCreating] = useState(false);
  const [isArchivedOpen, setIsArchivedOpen] = useState(false);
  const [projectToDelete, setProjectToDelete] = useState<Project | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [pinnedIds, setPinnedIds] = useState<string[]>(() =>
    getStoredPinnedIds(workspace.id),
  );

  const role = workspace.membership?.role;
  // The server decides; these only keep buttons that would be refused away.
  const canCreate = role !== "VIEWER";
  const canManage = role === "OWNER" || role === "ADMIN";
  const me = membersById.get(workspace.membership?.userId ?? "");
  const otherWorkspaces = workspaces.filter(({ id }) => id !== workspace.id);

  const active = projects.filter((project) => project.status !== "ARCHIVED");
  const archived = projects.filter((project) => project.status === "ARCHIVED");
  const isPinned = (project: Project): boolean => pinnedIds.includes(project.id);
  const ordered = [
    ...active.filter(isPinned),
    ...active.filter((project) => !isPinned(project)),
  ];

  // A pin outlives its project when someone else deletes it. Forget those.
  useEffect(() => {
    const stored = getStoredPinnedIds(workspace.id);
    const valid = stored.filter((id) => projects.some((p) => p.id === id));
    setPinnedIds(valid);
    if (valid.length !== stored.length) {
      storePinnedIds(workspace.id, valid);
    }
  }, [workspace.id, projects]);

  const togglePin = (project: Project): void => {
    const next = isPinned(project)
      ? pinnedIds.filter((id) => id !== project.id)
      : [...pinnedIds, project.id];
    setPinnedIds(next);
    storePinnedIds(workspace.id, next);
  };

  const setArchived = async (project: Project, archive: boolean): Promise<void> => {
    setError(null);
    try {
      onProjectUpdated(
        archive
          ? await api.archiveProject(workspace.id, project.id)
          : await api.restoreProject(workspace.id, project.id),
      );
    } catch (err) {
      setError(messageOf(err, "The project could not be changed."));
    }
  };

  const handleLogout = async (): Promise<void> => {
    if (isLoggingOut) return;
    setIsLoggingOut(true);
    try {
      await onLogout();
    } finally {
      setIsLoggingOut(false);
    }
  };

  const renderProject = (project: Project): React.ReactNode => {
    const isOpen = project.id === activeProject?.id;
    const isArchived = project.status === "ARCHIVED";
    if (renamingId === project.id) {
      return (
        <li key={project.id}>
          <ProjectNameForm
            initialName={project.name}
            submitLabel="Save"
            onSave={async (name) => {
              onProjectUpdated(await api.renameProject(workspace.id, project.id, name));
              setRenamingId(null);
            }}
            onCancel={() => setRenamingId(null)}
          />
        </li>
      );
    }

    return (
      <li
        key={project.id}
        className={`group relative flex items-center rounded-md transition-colors ${
          isOpen ? "bg-subtle text-ink" : "text-ink-secondary hover:bg-hover hover:text-ink"
        }`}
      >
        <button
          type="button"
          onClick={() => {
            onSelectProject(project);
            onNavigate();
          }}
          aria-current={isOpen ? "page" : undefined}
          className={`flex h-10 min-w-0 flex-1 items-center gap-2 rounded-md pl-2.5 pr-1 text-left md:h-8 ${
            isOpen ? "font-semibold" : ""
          }`}
        >
          <span className="truncate">{project.name}</span>
          {isPinned(project) && !isArchived && (
            <Pin className="h-3 w-3 shrink-0 text-ink-muted" aria-label="Pinned" />
          )}
        </button>
        {(canManage || !isArchived) && <Menu
          label={`Actions for ${project.name}`}
          align="end"
          trigger={<MoreHorizontal className="h-4 w-4" aria-hidden="true" />}
          className="mr-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded text-ink-muted opacity-0 transition-opacity hover:text-ink focus-visible:opacity-100 group-hover:opacity-100 aria-expanded:opacity-100 md:h-6 md:w-6 [@media(hover:none)]:opacity-100"
        >
          {!isArchived && (
            <MenuItem
              icon={isPinned(project) ? PinOff : Pin}
              onSelect={() => togglePin(project)}
            >
              {isPinned(project) ? "Unpin" : "Pin to top"}
            </MenuItem>
          )}
          {canManage && (
            <>
              {!isArchived && <MenuLine />}
              <MenuItem icon={Pencil} onSelect={() => setRenamingId(project.id)}>
                Rename
              </MenuItem>
              <MenuItem
                icon={isArchived ? ArchiveRestore : Archive}
                onSelect={() => void setArchived(project, !isArchived)}
              >
                {isArchived ? "Restore" : "Archive"}
              </MenuItem>
              <MenuLine />
              <MenuItem
                icon={Trash2}
                tone="danger"
                onSelect={() => setProjectToDelete(project)}
              >
                Delete project…
              </MenuItem>
            </>
          )}
        </Menu>}
      </li>
    );
  };

  return (
    <aside className="flex h-full flex-col text-sm">
      <div className="shrink-0 p-2">
        <Menu
          trigger={
            <>
              <BrandMark className="h-6 w-6 shrink-0 text-accent" />
              <span className="min-w-0 flex-1 truncate text-left font-display text-[15px]">
                {workspace.name}
              </span>
              <ChevronsUpDown className="h-4 w-4 shrink-0 text-ink-muted" aria-hidden="true" />
            </>
          }
          className="flex h-11 w-full items-center gap-2 rounded-md px-2 transition-colors hover:bg-hover aria-expanded:bg-hover"
        >
          {otherWorkspaces.length > 0 && <MenuHeading>Switch to</MenuHeading>}
          {otherWorkspaces.map((other) => (
            <MenuItem key={other.id} onSelect={() => onSelectWorkspace(other)}>
              {other.name}
            </MenuItem>
          ))}
          {otherWorkspaces.length > 0 && <MenuLine />}
          <MenuItem icon={LayoutGrid} onSelect={onSwitchWorkspace}>
            All workspaces
          </MenuItem>
        </Menu>
      </div>

      {onNewItem && (
        <div className="shrink-0 px-2 pb-0.5">
          <button
            type="button"
            onClick={onNewItem}
            aria-keyshortcuts="c"
            className="flex h-10 w-full items-center gap-2.5 rounded-md px-2.5 text-ink-secondary transition-colors hover:bg-hover hover:text-ink md:h-8"
          >
            <Plus className="h-4 w-4 text-ink-muted" aria-hidden="true" />
            New item
            <kbd
              aria-hidden="true"
              className="ml-auto hidden font-sans text-xs font-normal text-ink-muted md:inline"
            >
              C
            </kbd>
          </button>
        </div>
      )}
      <nav aria-label="Workspace" className="shrink-0 space-y-0.5 px-2">
        {SECTIONS.map(({ section, icon: Icon }) => (
          <button
            key={section}
            type="button"
            onClick={() => {
              navigate({ kind: section, workspaceId: workspace.id });
              onNavigate();
            }}
            aria-current={section === openSection ? "page" : undefined}
            className={`flex h-10 w-full items-center gap-2.5 rounded-md px-2.5 transition-colors md:h-8 ${
              section === openSection
                ? "bg-subtle font-semibold text-ink"
                : "text-ink-secondary hover:bg-hover hover:text-ink"
            }`}
          >
            <Icon className="h-4 w-4 text-ink-muted" aria-hidden="true" />
            {SECTION_NAMES[section]}
            {section === "overview" && waitingCount > 0 && (
              <span className="ml-auto rounded-full bg-accent px-1.5 text-xs font-semibold tabular-nums text-accent-fg">
                {waitingCount}
                <span className="sr-only"> waiting for you</span>
              </span>
            )}
            {section === "search" && (
              <kbd className="ml-auto hidden font-sans text-xs font-normal text-ink-muted md:inline">
                {IS_MAC ? "⌘ K" : "Ctrl K"}
              </kbd>
            )}
          </button>
        ))}
      </nav>

      <nav aria-label="Projects" className="min-h-0 flex-1 overflow-y-auto px-2 pb-4 pt-2">
        <div className="mb-1 flex h-8 items-center justify-between pl-2.5">
          <h2 className="text-[13px] text-ink-muted">Projects</h2>
          {canCreate && (
            <button
              type="button"
              onClick={() => setIsCreating(true)}
              aria-label="New project"
              title="New project"
              className="mr-1 inline-flex h-8 w-8 items-center justify-center rounded text-ink-muted transition-colors hover:bg-hover hover:text-ink md:h-6 md:w-6"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>

        {error && (
          <p role="alert" className={`${ALERT} mb-2 text-[13px]`}>
            {error}
          </p>
        )}

        {isCreating && (
          <ProjectNameForm
            submitLabel="Create"
            onCancel={() => setIsCreating(false)}
            onSave={async (name) => {
              const project = await api.createProject(workspace.id, name);
              setIsCreating(false);
              onProjectCreated(project);
              onNavigate();
            }}
          />
        )}

        <ul className="space-y-0.5">{ordered.map(renderProject)}</ul>

        {archived.length > 0 && (
          <div className="mt-4">
            <button
              type="button"
              onClick={() => setIsArchivedOpen((current) => !current)}
              aria-expanded={isArchivedOpen}
              className="flex h-8 w-full items-center gap-1 rounded-md pl-1.5 text-[13px] text-ink-muted transition-colors hover:text-ink"
            >
              <ChevronRight
                className={`h-3.5 w-3.5 transition-transform ${isArchivedOpen ? "rotate-90" : ""}`}
                aria-hidden="true"
              />
              Archived
              <span className="tabular-nums">{archived.length}</span>
            </button>
            {isArchivedOpen && (
              <ul className="space-y-0.5">{archived.map(renderProject)}</ul>
            )}
          </div>
        )}
      </nav>

      <div className="shrink-0 border-t border-line p-2">
        <button
          type="button"
          onClick={onOpenMembers}
          className="flex h-10 w-full items-center gap-2.5 rounded-md px-2.5 text-ink-secondary transition-colors hover:bg-hover hover:text-ink md:h-8"
        >
          <Users className="h-4 w-4 text-ink-muted" aria-hidden="true" />
          Members
          {members.length > 0 && (
            <span className="ml-auto text-[13px] tabular-nums text-ink-muted">
              {members.length}
            </span>
          )}
        </button>

        <Menu
          trigger={
            <>
              <Avatar name={me?.user.displayName} tone={me?.userId} />
              <span className="min-w-0 flex-1 truncate text-left">
                {isLoggingOut ? "Logging out…" : (me?.user.displayName ?? "Account")}
              </span>
              <span className="text-[13px] text-ink-muted">{roleLabel(role)}</span>
            </>
          }
          className="mt-0.5 flex h-11 w-full items-center gap-2.5 rounded-md px-2 text-ink-secondary transition-colors hover:bg-hover hover:text-ink aria-expanded:bg-hover md:h-10"
        >
          <MenuItem icon={UserRound} onSelect={onOpenAccount}>
            Account settings
          </MenuItem>
          <MenuLine />
          <MenuHeading>Theme</MenuHeading>
          {THEMES.map((theme) => (
            <MenuCheck
              key={theme.mode}
              exclusive
              checked={mode === theme.mode}
              onSelect={() => setMode(theme.mode)}
            >
              {theme.label}
            </MenuCheck>
          ))}
          <MenuLine />
          <MenuItem icon={LogOut} onSelect={() => void handleLogout()}>
            Log out
          </MenuItem>
        </Menu>
      </div>

      {projectToDelete && (
        <DeleteProjectDialog
          workspaceId={workspace.id}
          project={projectToDelete}
          onClose={() => setProjectToDelete(null)}
          onDeleted={() => {
            storePinnedIds(
              workspace.id,
              pinnedIds.filter((id) => id !== projectToDelete.id),
            );
            setProjectToDelete(null);
            onProjectDeleted(projectToDelete.id);
          }}
        />
      )}
    </aside>
  );
};

/** For a new project and for one that gets another name. */
const ProjectNameForm: React.FC<{
  initialName?: string;
  submitLabel: string;
  /** Takes the form away when it succeeds. */
  onSave: (name: string) => Promise<void>;
  onCancel: () => void;
}> = ({ initialName = "", submitLabel, onSave, onCancel }) => {
  const [name, setName] = useState(initialName);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (!name.trim() || isSaving) return;

    setIsSaving(true);
    setError(null);
    try {
      await onSave(name.trim());
    } catch (err) {
      setError(messageOf(err, "The project could not be saved."));
      setIsSaving(false);
    }
  };

  return (
    <form
      onSubmit={(event) => void handleSubmit(event)}
      onKeyDown={(event) => {
        if (event.key === "Escape") onCancel();
      }}
      className="mb-2 space-y-2 px-0.5"
    >
      <input
        type="text"
        autoFocus
        maxLength={100}
        value={name}
        onChange={(event) => setName(event.target.value)}
        onFocus={(event) => event.target.select()}
        placeholder="Project name"
        aria-label="Project name"
        disabled={isSaving}
        className="field"
      />
      {error && (
        <p role="alert" className="text-[13px] text-danger">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-1.5">
        <button type="button" onClick={onCancel} disabled={isSaving} className={BUTTON_QUIET}>
          Cancel
        </button>
        <button
          type="submit"
          disabled={isSaving || !name.trim()}
          className={`${BUTTON_PRIMARY} md:h-8`}
        >
          {isSaving ? "Saving…" : submitLabel}
        </button>
      </div>
    </form>
  );
};

const DeleteProjectDialog: React.FC<{
  workspaceId: string;
  project: Project;
  onClose: () => void;
  onDeleted: () => void;
}> = ({ workspaceId, project, onClose, onDeleted }) => {
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleDelete = async (): Promise<void> => {
    setIsDeleting(true);
    setError(null);
    try {
      await api.deleteProject(workspaceId, project.id);
      onDeleted();
    } catch (err) {
      setError(messageOf(err, "The project could not be deleted."));
      setIsDeleting(false);
    }
  };

  return (
    <Dialog title={`Delete ${project.name}?`} onClose={onClose} locked={isDeleting}>
      <p className="text-ink-secondary">
        Its work items, workflows, specifications and pipelines are deleted with
        it. This cannot be undone. To keep them, archive the project instead.
      </p>
      {error && (
        <p role="alert" className={`${ALERT} mt-4`}>
          {error}
        </p>
      )}
      <div className="mt-6 flex justify-end gap-2">
        <button type="button" onClick={onClose} disabled={isDeleting} className={BUTTON_SECONDARY}>
          Cancel
        </button>
        <button
          type="button"
          onClick={() => void handleDelete()}
          disabled={isDeleting}
          className={BUTTON_DANGER}
        >
          {isDeleting ? "Deleting…" : "Delete project"}
        </button>
      </div>
    </Dialog>
  );
};
