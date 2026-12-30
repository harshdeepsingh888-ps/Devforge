import React, { useEffect, useId, useState } from "react";

import { ApiError } from "../../services/api-client";
import { loadDraft, storeDraft } from "../../services/draft-storage";
import {
  isComplete,
  readDraft,
  type DecisionText,
} from "../../services/decisions";
import { DECISION_PROSE_MAX_LENGTH, TITLE_MAX_LENGTH } from "../../services/text-limits";
import type { Project } from "../../types/api.types";
import { GrowingText } from "../ui/GrowingText";
import { TooLong } from "../ui/TooLong";
import { ALERT, BUTTON_PRIMARY, BUTTON_SECONDARY, FIELD_LABEL } from "../ui/controls";

/** The three questions a decision answers, worded the same to write and to read. */
export const QUESTIONS = [
  { key: "context", title: "What came up", hint: "The problem, and what limits the choice." },
  { key: "decision", title: "What we choose", hint: "One clear sentence first, then the details." },
  { key: "consequences", title: "What follows from it", hint: "What gets easier, and what it costs." },
] as const;

interface DecisionFormProps {
  /** Where an unfinished text is kept, so leaving the page does not lose it. */
  draftKey: string;
  /** The decision being edited, as last loaded. */
  initial?: DecisionText & { updatedAt: string };
  /** Offered only for a new decision: it cannot be moved later. */
  projects?: Project[];
  submitLabel: string;
  onSubmit: (text: DecisionText, projectId: string | null) => Promise<void>;
  onCancel: () => void;
}

export const DecisionForm: React.FC<DecisionFormProps> = ({
  draftKey,
  initial,
  projects,
  submitLabel,
  onSubmit,
  onCancel,
}) => {
  const id = useId();
  const [draft] = useState(() => readDraft(loadDraft(draftKey)));
  const [text, setText] = useState(
    draft ?? {
      title: initial?.title ?? "",
      context: initial?.context ?? "",
      decision: initial?.decision ?? "",
      consequences: initial?.consequences ?? "",
      projectId: "",
      basedOn: initial?.updatedAt ?? "",
    },
  );
  const isOutdated = draft !== null && draft.basedOn !== (initial?.updatedAt ?? "");
  // A project can be gone by the time a draft is picked up again.
  const projectId = projects?.some(({ id }) => id === text.projectId) ? text.projectId : "";
  const [isTouched, setIsTouched] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const change = (part: Partial<typeof text>): void => {
    setText((current) => ({ ...current, ...part }));
    setIsTouched(true);
    setError(null);
  };

  useEffect(() => {
    if (isTouched) storeDraft(draftKey, JSON.stringify(text));
  }, [draftKey, isTouched, text]);

  const isTooLong =
    text.title.length > TITLE_MAX_LENGTH ||
    QUESTIONS.some(({ key }) => text[key].length > DECISION_PROSE_MAX_LENGTH);

  const handleSubmit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (!isComplete(text) || isTooLong || isSaving) return;

    const { title, context, decision, consequences } = text;
    setIsSaving(true);
    setError(null);
    try {
      await onSubmit({ title, context, decision, consequences }, projectId || null);
      storeDraft(draftKey, null);
    } catch (err) {
      // Decided meanwhile: there is nothing left to edit.
      if (err instanceof ApiError && err.statusCode === 409) storeDraft(draftKey, null);
      setError(err instanceof Error ? err.message : "The decision could not be saved.");
      setIsSaving(false);
    }
  };

  return (
    <form onSubmit={(event) => void handleSubmit(event)} className="space-y-6">
      {isOutdated ? (
        <p role="alert" className={ALERT}>
          This decision was changed after you began this text. Saving replaces the newer
          version; discard yours to see it.
        </p>
      ) : draft && (
        <p className="text-[13px] text-ink-muted">
          This is the unfinished text you left here. Discard it to start over.
        </p>
      )}
      <div>
        <label htmlFor={`${id}-title`} className={FIELD_LABEL}>
          Title
        </label>
        <input
          id={`${id}-title`}
          type="text"
          required
          autoFocus
          autoComplete="off"
          value={text.title}
          onChange={(event) => change({ title: event.target.value })}
          disabled={isSaving}
          className="field"
        />
        <TooLong text={text.title} limit={TITLE_MAX_LENGTH} />
      </div>

      {projects && (
        <div>
          <label htmlFor={`${id}-project`} className={FIELD_LABEL}>
            Applies to
          </label>
          <select
            id={`${id}-project`}
            value={projectId}
            onChange={(event) => change({ projectId: event.target.value })}
            disabled={isSaving}
            className="field sm:w-72"
          >
            <option value="">The whole workspace</option>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </select>
        </div>
      )}

      {QUESTIONS.map(({ key, title, hint }) => (
        <div key={key}>
          <label htmlFor={`${id}-${key}`} className={FIELD_LABEL}>
            {title}
          </label>
          <p id={`${id}-${key}-hint`} className="-mt-1 mb-2 text-[13px] text-ink-muted">
            {hint}
          </p>
          <GrowingText
            id={`${id}-${key}`}
            aria-describedby={`${id}-${key}-hint`}
            required
            value={text[key]}
            onChange={(event) => change({ [key]: event.target.value })}
            disabled={isSaving}
            className="field min-h-24"
          />
          <TooLong text={text[key]} limit={DECISION_PROSE_MAX_LENGTH} />
        </div>
      ))}

      {error && (
        <p role="alert" className={ALERT}>
          {error}
        </p>
      )}

      <div className="flex gap-2">
        <button type="submit" disabled={isSaving || isTooLong || !isComplete(text)} className={BUTTON_PRIMARY}>
          {isSaving ? "Saving…" : submitLabel}
        </button>
        <button
          type="button"
          onClick={() => {
            storeDraft(draftKey, null);
            onCancel();
          }}
          disabled={isSaving}
          className={BUTTON_SECONDARY}
        >
          Discard
        </button>
      </div>
    </form>
  );
};
