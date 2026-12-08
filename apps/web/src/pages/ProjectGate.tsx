import React, { useState } from "react";
import { ArrowRight } from "lucide-react";
import { api } from "../api/api";
import type { Project, Workspace } from "../types/api.types";

interface ProjectGateProps {
  workspace: Workspace;
  projects: Project[];
  onSelectProject: (project: Project) => void;
  onProjectCreated: (project: Project) => void;
}

export const ProjectGate: React.FC<ProjectGateProps> = ({
  workspace,
  projects,
  onSelectProject,
  onProjectCreated,
}) => {
  const [name, setName] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleCreate = async (
    event: React.FormEvent<HTMLFormElement>,
  ) => {
    event.preventDefault();

    const projectName = name.trim();
    if (!projectName || isSubmitting) return;

    setIsSubmitting(true);
    setError(null);

    try {
      const project = await api.createProject(workspace.id, projectName);
      setName("");
      onProjectCreated(project);
    } catch (err) {
      console.error("Failed to create project:", err);
      setError(
        err instanceof Error ? err.message : "Failed to create project.",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const activeProjects = projects.filter((p) => p.status !== "ARCHIVED");

  return (
    <main className="flex min-h-screen items-center justify-center bg-page p-6 text-ink font-sans select-none">
      <section className="w-full max-w-lg space-y-6 rounded-2xl border border-line bg-surface p-8 shadow-sm">
        <div>
          <span className="font-sans text-xs font-semibold text-ink-muted">
            Workspace: {workspace.name}
          </span>
          <h1 className="mt-1 font-display text-4xl font-normal tracking-tight text-ink">
            {activeProjects.length === 0 ? "Create project" : "Select project"}
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            {activeProjects.length === 0
              ? "Projects organize engineering work inside this workspace."
              : "Select a project to open its work stream."}
          </p>
        </div>

        {activeProjects.length > 0 && (
          <div className="space-y-2">
            {activeProjects.map((project) => (
              <button
                key={project.id}
                type="button"
                onClick={() => onSelectProject(project)}
                className="flex w-full items-center justify-between rounded-xl border border-line bg-card px-4 py-3 text-left transition hover:border-line-strong hover:bg-hover/40 shadow-xs"
              >
                <span className="font-semibold text-sm text-ink">
                  {project.name}
                </span>
                <span className="inline-flex items-center gap-1 text-xs text-ink-muted">Open<ArrowRight className="h-3.5 w-3.5" aria-hidden="true" /></span>
              </button>
            ))}
          </div>
        )}

        <form onSubmit={handleCreate} className="border-t border-line pt-6 space-y-4">
          <div>
            <label
              htmlFor="project-name"
              className="block font-sans text-xs font-semibold text-ink-muted"
            >
              {activeProjects.length === 0 ? "Project name *" : "Create another project"}
            </label>

            <input
              id="project-name"
              name="projectName"
              type="text"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                if (error) setError(null);
              }}
              placeholder="e.g. Core Engine"
              autoComplete="off"
              autoFocus={projects.length === 0}
              disabled={isSubmitting}
              className="mt-1.5 w-full rounded-lg border border-line bg-card px-3.5 py-2 text-xs text-ink placeholder:text-ink-muted outline-none transition focus:border-focus focus:ring-1 focus:ring-focus/10 font-sans"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700 font-sans"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={isSubmitting || !name.trim()}
            className="w-full rounded-full bg-accent px-4 py-2.5 text-xs font-semibold text-accent-fg shadow-xs transition hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-40"
          >
            {isSubmitting ? "Creating…" : "Create project"}
          </button>
        </form>
      </section>
    </main>
  );
};