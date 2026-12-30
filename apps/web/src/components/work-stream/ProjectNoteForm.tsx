import React, { useState } from "react";

import { api } from "../../api/api";
import { loadDraft, storeDraft } from "../../services/draft-storage";
import { PROJECT_NOTE_MAX_LENGTH, projectNoteDraftKey } from "../../services/standing";
import type { Project, ProjectStanding, Workspace } from "../../types/api.types";
import { GrowingText } from "../ui/GrowingText";
import { TooLong } from "../ui/TooLong";
import { ALERT, BUTTON_PRIMARY, BUTTON_QUIET, BUTTON_SECONDARY } from "../ui/controls";

/** Where someone writes down where they stopped. Closed until it is needed. */
export const ProjectNoteForm: React.FC<{
  workspace: Workspace;
  project: Project;
  onLeft: (standing: ProjectStanding) => void;
}> = ({ workspace, project, onLeft }) => {
  const draftKey = projectNoteDraftKey(workspace, project.id);
  const [text, setText] = useState(() => loadDraft(draftKey) ?? "");
  const [isOpen, setIsOpen] = useState(text !== "");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const change = (next: string): void => {
    setText(next);
    storeDraft(draftKey, next.trim() ? next : null);
  };

  const close = (): void => {
    change("");
    setError(null);
    setIsOpen(false);
  };

  const isTooLong = text.trim().length > PROJECT_NOTE_MAX_LENGTH;
  const save = async (): Promise<void> => {
    if (!text.trim() || isTooLong || isSaving) return;

    setIsSaving(true);
    setError(null);
    try {
      const standing = await api.leaveProjectNote(workspace.id, project.id, text.trim());
      close();
      onLeft(standing);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The note was not saved.");
    } finally {
      setIsSaving(false);
    }
  };

  if (!isOpen) {
    return (
      <button type="button" onClick={() => setIsOpen(true)} className={BUTTON_SECONDARY}>
        Write where you stopped
      </button>
    );
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <label htmlFor="project-note" className="font-medium">
        Where did you stop?
      </label>
      <p id="project-note-hint" className="mb-2 mt-0.5 text-[13px] text-ink-muted">
        What works, what does not yet, and the next step. Everyone in the workspace can read it,
        and it cannot be changed later.
      </p>
      <GrowingText
        id="project-note"
        aria-describedby="project-note-hint"
        autoFocus
        value={text}
        disabled={isSaving}
        onChange={(event) => change(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            void save();
          }
        }}
        className="field min-h-24"
      />
      <TooLong text={text.trim()} limit={PROJECT_NOTE_MAX_LENGTH} />
      {error && (
        <p role="alert" className={`${ALERT} mt-3`}>
          {error}
        </p>
      )}
      <div className="mt-3 flex items-center gap-2">
        <button type="submit" disabled={!text.trim() || isTooLong || isSaving} className={BUTTON_PRIMARY}>
          {isSaving ? "Saving…" : "Save note"}
        </button>
        <button type="button" onClick={close} disabled={isSaving} className={BUTTON_QUIET}>
          Cancel
        </button>
      </div>
    </form>
  );
};
