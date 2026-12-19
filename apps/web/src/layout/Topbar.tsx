import React, { useEffect, useRef, useState } from "react";
import {
  ArrowLeftRight,
  Check,
  ChevronDown,
  LogOut,
  Menu,
  Monitor,
  Moon,
  Sun,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { Project, Workspace } from "../types/api.types";
import { useTheme } from "../context/ThemeContext";

interface TopbarProps {
  workspace: Workspace;
  project: Project;
  projects?: Project[];
  onSelectProject?: (project: Project) => void;
  onSwitchWorkspace: () => void;
  onLogout: () => void | Promise<void>;
  onOpenMembers: () => void;
  onToggleMobileSidebar?: () => void;
}

const THEME_OPTIONS: { mode: "AUTO" | "LIGHT" | "DARK"; label: string; icon: LucideIcon }[] = [
  { mode: "AUTO", label: "Auto", icon: Monitor },
  { mode: "LIGHT", label: "Light", icon: Sun },
  { mode: "DARK", label: "Dark", icon: Moon },
];

const ACTION_BUTTON =
  "inline-flex h-9 min-w-9 items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-ink-secondary transition duration-150 hover:bg-hover hover:text-ink active:bg-subtle disabled:cursor-wait disabled:opacity-60 sm:h-8 sm:min-w-0";

export const Topbar: React.FC<TopbarProps> = ({
  workspace,
  project,
  projects = [],
  onSelectProject,
  onSwitchWorkspace,
  onLogout,
  onOpenMembers,
  onToggleMobileSidebar,
}) => {
  const [isProjectMenuOpen, setIsProjectMenuOpen] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const projectMenuRef = useRef<HTMLDivElement>(null);
  const { mode, resolvedTheme, setMode } = useTheme();
  const currentThemeIndex = Math.max(
    0,
    THEME_OPTIONS.findIndex((option) => option.mode === mode),
  );
  const currentTheme = THEME_OPTIONS[currentThemeIndex]!;
  const nextTheme =
    THEME_OPTIONS[(currentThemeIndex + 1) % THEME_OPTIONS.length]!;
  const CurrentThemeIcon = currentTheme.icon;

  // Close dropdown on outside click or Escape key
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (
        projectMenuRef.current &&
        !projectMenuRef.current.contains(e.target as Node)
      ) {
        setIsProjectMenuOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsProjectMenuOpen(false);
      }
    };

    if (isProjectMenuOpen) {
      document.addEventListener("mousedown", handleOutsideClick);
      document.addEventListener("keydown", handleKeyDown);
    }
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isProjectMenuOpen]);

  const handleLogout = async () => {
    if (isLoggingOut) return;
    setIsLoggingOut(true);
    try {
      await onLogout();
    } finally {
      setIsLoggingOut(false);
    }
  };

  return (
    <header className="sticky top-0 z-30 flex h-12 shrink-0 items-center justify-between border-b border-line bg-card px-4 md:px-6 select-none">
      {/* LEFT: BREADCRUMB HIERARCHY */}
      <div className="flex min-w-0 items-center gap-1.5 text-sm font-sans">
        {onToggleMobileSidebar && (
          <button
            type="button"
            onClick={onToggleMobileSidebar}
            className="mr-1 inline-flex h-9 w-9 items-center justify-center rounded-lg text-ink-secondary transition duration-150 hover:bg-hover hover:text-ink active:bg-subtle md:hidden"
            aria-label="Open sidebar"
          >
            <Menu className="h-[18px] w-[18px]" aria-hidden="true" />
          </button>
        )}

        {/* WORKSPACE BREADCRUMB BUTTON */}
        <button
          type="button"
          onClick={onSwitchWorkspace}
          className="hidden rounded-md px-1.5 py-1 font-medium text-ink-secondary transition duration-150 hover:bg-hover hover:text-ink sm:block"
          title={`Switch workspace (${workspace.name})`}
        >
          <span className="block max-w-[140px] truncate sm:max-w-[200px]">
            {workspace.name}
          </span>
        </button>

        <span className="hidden text-ink-muted/50 sm:inline" aria-hidden="true">
          /
        </span>

        {/* PROJECT BREADCRUMB / DROPDOWN SELECTOR */}
        <div className="relative" ref={projectMenuRef}>
          <button
            type="button"
            onClick={() => setIsProjectMenuOpen((prev) => !prev)}
            aria-haspopup="true"
            aria-expanded={isProjectMenuOpen}
            className="group flex items-center gap-1 rounded-md px-1.5 py-1 font-semibold text-ink transition duration-150 hover:bg-hover"
            title={projects.length > 1 ? "Switch project" : undefined}
          >
            <span className="block max-w-[42vw] truncate sm:max-w-[200px]">
              {project.name}
            </span>
            {projects.length > 1 && (
              <ChevronDown
                className={`h-3.5 w-3.5 text-ink-muted transition-transform duration-150 group-hover:text-ink ${
                  isProjectMenuOpen ? "rotate-180" : ""
                }`}
                aria-hidden="true"
              />
            )}
          </button>

          {/* PROJECT SWITCHER DROPDOWN */}
          {isProjectMenuOpen && projects.length > 0 && (
            <div className="absolute left-0 top-full z-50 mt-1 w-60 rounded-xl border border-line bg-card p-1.5 shadow-xl animate-in fade-in zoom-in-95 duration-100">
              <div className="border-b border-line-soft px-2.5 pb-1.5 pt-1 text-xs font-medium text-ink-muted">
                Switch project
              </div>
              <div className="mt-1 max-h-56 space-y-0.5 overflow-y-auto">
                {projects.map((p) => {
                  const isActive = p.id === project.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        if (onSelectProject) onSelectProject(p);
                        setIsProjectMenuOpen(false);
                      }}
                      className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-sm transition duration-150 ${
                        isActive
                          ? "bg-subtle font-semibold text-ink"
                          : "font-normal text-ink-secondary hover:bg-hover hover:text-ink"
                      }`}
                    >
                      <span className="truncate">{p.name}</span>
                      {isActive && (
                        <Check
                          className="ml-2 h-4 w-4 shrink-0 text-accent"
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <span className="hidden text-ink-muted/50 sm:inline" aria-hidden="true">
          /
        </span>

        {/* WORK STREAM CONTEXT LABEL */}
        <span className="hidden text-sm font-medium text-ink-secondary sm:inline">
          Work stream
        </span>
      </div>

      {/* RIGHT: THEME CONTROL & WORKSPACE ACTIONS */}
      <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
        {/* THEME ON A PHONE: one button that steps Auto, Light, Dark. The
            workspace name and the "switch workspace" button are left out of the
            bar on a phone for room; the menu on the left has both. */}
        <button
          type="button"
          onClick={() => setMode(nextTheme.mode)}
          className={`${ACTION_BUTTON} sm:hidden`}
          aria-label={`Theme: ${currentTheme.label}. Switch to ${nextTheme.label}`}
        >
          <CurrentThemeIcon className="h-4 w-4" aria-hidden="true" />
        </button>

        {/* THEME MODE: three icon buttons, the name is the tooltip and the accessible label */}
        <div
          className="hidden items-center rounded-lg bg-subtle p-0.5 sm:inline-flex"
          role="radiogroup"
          aria-label="Theme"
        >
          {THEME_OPTIONS.map(({ mode: optionMode, label, icon: Icon }) => {
            const selected = mode === optionMode;
            return (
              <button
                key={optionMode}
                type="button"
                onClick={() => setMode(optionMode)}
                role="radio"
                aria-checked={selected}
                aria-label={label}
                title={
                  optionMode === "AUTO"
                    ? `Auto (follows your system, currently ${resolvedTheme})`
                    : label
                }
                className={`inline-flex h-7 w-7 items-center justify-center rounded-md transition duration-150 ${
                  selected
                    ? "bg-card text-ink shadow-2xs"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
              </button>
            );
          })}
        </div>

        <span className="mx-1 hidden h-5 w-px bg-line sm:block" aria-hidden="true" />

        <button type="button" onClick={onOpenMembers} className={ACTION_BUTTON}>
          <Users className="h-4 w-4" aria-hidden="true" />
          <span className="hidden sm:inline">Members</span>
          <span className="sr-only sm:hidden">Members</span>
        </button>

        <button
          type="button"
          onClick={onSwitchWorkspace}
          className={`${ACTION_BUTTON} hidden sm:inline-flex`}
          title="Switch workspace"
        >
          <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
          <span className="hidden lg:inline">Switch workspace</span>
          <span className="sr-only lg:hidden">Switch workspace</span>
        </button>

        <button
          type="button"
          onClick={handleLogout}
          disabled={isLoggingOut}
          className={ACTION_BUTTON}
          title="Log out"
        >
          <LogOut className="h-4 w-4" aria-hidden="true" />
          <span className="hidden lg:inline">
            {isLoggingOut ? "Logging out…" : "Log out"}
          </span>
          <span className="sr-only lg:hidden">Log out</span>
        </button>
      </div>
    </header>
  );
};
