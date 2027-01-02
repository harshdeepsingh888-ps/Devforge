import React, { useEffect, useRef, useState } from "react";
import { Menu as MenuIcon } from "lucide-react";

import { AccountPanel } from "../components/account/AccountPanel";
import { MembersPanel } from "../components/workspace/MembersPanel";
import { Dialog } from "../components/ui/Dialog";
import { BUTTON_ICON } from "../components/ui/controls";
import { ItemRefsProvider } from "../context/ItemRefsContext";
import { useNavigate } from "../context/NavigateContext";
import { PeopleProvider, usePeople } from "../context/PeopleContext";
import { WaitingProvider } from "../context/WaitingContext";
import { useTitle } from "../hooks/useTitle";
import { IS_MAC, SEARCH_FIELD_ID } from "../services/search";
import type { Project, Workspace, WorkspaceRole } from "../types/api.types";
import { NewItemHost } from "./NewItemHost";
import { SECTION_NAMES, Sidebar, type WorkspaceSection } from "./Sidebar";

interface AppShellProps {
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
  onLeaveWorkspace: () => void;
  onOwnRoleChanged: (role: WorkspaceRole) => void;
  onLogout: () => void | Promise<void>;
  children: React.ReactNode;
}

export const AppShell: React.FC<AppShellProps> = (props) => (
  <PeopleProvider key={props.workspace.id} workspaceId={props.workspace.id}>
    <ItemRefsProvider workspaceId={props.workspace.id}>
      <WaitingProvider
        workspaceId={props.workspace.id}
        screen={props.activeProject?.id ?? props.openSection ?? ""}
      >
        <Shell {...props} />
      </WaitingProvider>
    </ItemRefsProvider>
  </PeopleProvider>
);

const Shell: React.FC<AppShellProps> = ({
  onLeaveWorkspace,
  onOwnRoleChanged,
  children,
  ...sidebar
}) => {
  const { workspace, activeProject } = sidebar;
  const [isNavOpen, setIsNavOpen] = useState(false);
  const [isMembersOpen, setIsMembersOpen] = useState(false);
  const [isAccountOpen, setIsAccountOpen] = useState(false);
  const { reload } = usePeople();

  const navigate = useNavigate();
  const { openSection } = sidebar;
  // Each page of the decisions has a name of its own.
  const isNamedHere = !activeProject && openSection && openSection !== "decisions";
  useTitle(isNamedHere ? SECTION_NAMES[openSection] : null);
  useEffect(() => {
    const openSearch = (event: KeyboardEvent): void => {
      const isPressed = IS_MAC
        ? event.metaKey && !event.ctrlKey
        : event.ctrlKey && !event.metaKey;
      if (event.key.toLowerCase() !== "k" || !isPressed) return;
      if (event.shiftKey || event.altKey || document.querySelector("dialog[open]")) return;
      event.preventDefault();
      const field = document.getElementById(SEARCH_FIELD_ID);
      if (field instanceof HTMLInputElement) field.select();
      else navigate({ kind: "search", workspaceId: workspace.id });
    };
    window.addEventListener("keydown", openSearch);
    return () => window.removeEventListener("keydown", openSearch);
  }, [navigate, workspace.id]);

  const navButtonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!isNavOpen) return;
    const closeNav = (event: KeyboardEvent): void => {
      // A field inside keeps Escape to itself, as an open menu does.
      const isTheirs =
        (event.target as HTMLElement).closest("input") || document.querySelector("dialog[open]");
      if (event.key !== "Escape" || isTheirs) return;
      setIsNavOpen(false);
      navButtonRef.current?.focus();
    };
    window.addEventListener("keydown", closeNav);
    return () => window.removeEventListener("keydown", closeNav);
  }, [isNavOpen]);

  const closeMembers = (): void => {
    setIsMembersOpen(false);
    reload();
  };

  const renderShell = (
    openNewItem: (() => void) | null,
    notice: React.ReactNode,
  ): React.ReactNode => (
    <div className="flex h-dvh w-screen flex-col overflow-hidden bg-page text-ink md:flex-row">
      {/* On a phone the sidebar is behind a button and only the screen's name stays. */}
      <header className="flex h-12 shrink-0 items-center gap-1 border-b border-line bg-surface px-1.5 md:hidden">
        <button
          ref={navButtonRef}
          type="button"
          onClick={() => setIsNavOpen(true)}
          aria-label="Open navigation"
          className={BUTTON_ICON}
        >
          <MenuIcon className="h-5 w-5" aria-hidden="true" />
        </button>
        <span className="min-w-0 truncate font-display text-base">
          {activeProject?.name ?? (sidebar.openSection && SECTION_NAMES[sidebar.openSection])}
        </span>
      </header>

      {isNavOpen && (
        <button
          type="button"
          aria-label="Close navigation"
          onClick={() => setIsNavOpen(false)}
          className="fixed inset-0 z-40 bg-scrim md:hidden"
        />
      )}
      <div
        className={`h-full w-[260px] shrink-0 border-r border-line bg-surface md:static md:block md:w-[232px] ${
          isNavOpen ? "fixed inset-y-0 left-0 z-40" : "hidden"
        }`}
      >
        <Sidebar
          {...sidebar}
          onNavigate={() => setIsNavOpen(false)}
          onNewItem={
            openNewItem &&
            (() => {
              setIsNavOpen(false);
              openNewItem();
            })
          }
          onOpenMembers={() => {
            setIsNavOpen(false);
            setIsMembersOpen(true);
          }}
          onOpenAccount={() => {
            setIsNavOpen(false);
            setIsAccountOpen(true);
          }}
        />
      </div>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {notice}
        {children}
      </div>

      {isAccountOpen && (
        <Dialog title="Account settings" shape="sheet" onClose={() => setIsAccountOpen(false)}>
          <AccountPanel onRenamed={reload} />
        </Dialog>
      )}

      {isMembersOpen && (
        <Dialog title="Members" shape="sheet" onClose={closeMembers}>
          <MembersPanel
            workspace={workspace}
            onLeave={onLeaveWorkspace}
            onOwnRoleChanged={onOwnRoleChanged}
          />
        </Dialog>
      )}
    </div>
  );

  return (
    <NewItemHost
      workspace={workspace}
      projects={sidebar.projects}
      activeProject={activeProject}
    >
      {({ open, notice }) => renderShell(open, notice)}
    </NewItemHost>
  );
};
