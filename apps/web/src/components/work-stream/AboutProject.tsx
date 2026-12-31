import React, { useState } from "react";

import { api } from "../../api/api";
import { useEditedText } from "../../hooks/useEditedText";
import { ApiError } from "../../services/api-client";
import { PROJECT_ABOUT_MAX_LENGTH, tooLongMessage } from "../../services/text-limits";
import type { ProjectAbout, Workspace } from "../../types/api.types";
import { TooLong } from "../ui/TooLong";
import { ALERT } from "../ui/controls";
import { DescriptionField } from "./DescriptionField";
import { UnsavedText } from "./UnsavedText";

/** What a project is, for whoever comes back to it. Saves itself when the field is left. */
export const AboutProject: React.FC<{
  workspace: Workspace;
  projectId: string;
  about: ProjectAbout;
  /** Also with the newer text of somebody else. */
  onStored: (about: ProjectAbout) => void;
}> = ({ workspace, projectId, about, onStored }) => {
  const [error, setError] = useState<string | null>(null);
  const canEdit = workspace.membership?.role !== "VIEWER";

  const edited = useEditedText({
    stored: about,
    draftKey: `devforge_project_about_${workspace.membership?.userId}_${projectId}`,
    clean: (text) => text.trim(),
    save: async (text, { version }) => {
      // Stays in the field, which says that it is too long.
      if (tooLongMessage(text, PROJECT_ABOUT_MAX_LENGTH)) return null;
      setError(null);
      try {
        const saved = await api.describeProject(workspace.id, projectId, text, version);
        onStored(saved);
        return saved;
      } catch (err) {
        if (err instanceof ApiError && err.errorType === "TEXT_CHANGED" && err.data) {
          onStored(err.data as ProjectAbout);
        } else {
          setError(err instanceof Error ? err.message : "The text was not saved.");
        }
        return null;
      }
    },
  });

  if (!canEdit && !about.text) return null;

  return (
    <section>
      <h2 className="mb-1 font-display text-base">About this project</h2>
      <DescriptionField
        label="About this project"
        placeholder="What it is, how to start it, where it runs. No passwords or keys."
        text={edited.text}
        canEdit={canEdit}
        onChange={edited.change}
        onSave={edited.saveIfCurrent}
      />
      <TooLong text={edited.text.trim()} limit={PROJECT_ABOUT_MAX_LENGTH} />
      <UnsavedText field="description" edited={edited} />
      {error && (
        <p role="alert" className={`${ALERT} mt-3`}>
          {error}
        </p>
      )}
    </section>
  );
};
