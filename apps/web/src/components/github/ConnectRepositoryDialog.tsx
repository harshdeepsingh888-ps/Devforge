import React, { useId, useState } from "react";

import { api } from "../../api/api";
import { parseGithubRepository } from "../../services/repositories";
import type { Project } from "../../types/api.types";
import { Dialog } from "../ui/Dialog";
import { ALERT, BUTTON_PRIMARY, BUTTON_SECONDARY, FIELD_LABEL } from "../ui/controls";

export const ConnectRepositoryDialog: React.FC<{
  workspaceId: string;
  /** Those it can belong to. */
  projects: readonly Project[];
  onClose: () => void;
  onConnected: (repositoryId: string) => void;
}> = ({ workspaceId, projects, onClose, onConnected }) => {
  const id = useId();
  const [input, setInput] = useState("");
  const [projectId, setProjectId] = useState(projects.length === 1 ? projects[0]!.id : "");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (isSaving) return;

    const repository = parseGithubRepository(input);
    if (!repository) {
      setError("Enter it as owner/name, or paste the repository's address on GitHub.");
      return;
    }

    setIsSaving(true);
    setError(null);
    try {
      onConnected((await api.connectRepository(workspaceId, repository, projectId || null)).id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The repository could not be connected.");
      setIsSaving(false);
    }
  };

  return (
    <Dialog title="Connect a repository" onClose={onClose} locked={isSaving}>
      <form onSubmit={(event) => void handleSubmit(event)}>
        <label htmlFor={id} className={FIELD_LABEL}>
          Repository on GitHub
        </label>
        <input
          id={id}
          data-first-field
          type="text"
          required
          maxLength={400}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="owner/name"
          value={input}
          onChange={(event) => {
            setInput(event.target.value);
            setError(null);
          }}
          disabled={isSaving}
          aria-describedby={`${id}-hint`}
          className="field"
        />
        <p id={`${id}-hint`} className="mt-2 text-[13px] text-ink-muted">
          You need to be able to change this repository's settings on GitHub. That is the
          next step.
        </p>
        {projects.length > 0 && (
          <>
            <label htmlFor={`${id}-project`} className={`${FIELD_LABEL} mt-5`}>
              Project
            </label>
            <select
              id={`${id}-project`}
              value={projectId}
              onChange={(event) => setProjectId(event.target.value)}
              disabled={isSaving}
              className="field"
            >
              <option value="">None, or several</option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </select>
          </>
        )}
        {error && (
          <p role="alert" className={`${ALERT} mt-4`}>
            {error}
          </p>
        )}
        <div className="mt-6 flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={isSaving} className={BUTTON_SECONDARY}>
            Cancel
          </button>
          <button type="submit" disabled={isSaving || !input.trim()} className={BUTTON_PRIMARY}>
            {isSaving ? "Connecting…" : "Continue"}
          </button>
        </div>
      </form>
    </Dialog>
  );
};
