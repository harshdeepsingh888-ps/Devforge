import React, { useId, useState } from "react";

import { ALERT, BUTTON_PRIMARY, FIELD_LABEL } from "./ui/controls";

/** One name and one button: how a workspace and a project are made. */
export const NameForm: React.FC<{
  label: string;
  placeholder: string;
  submitLabel: string;
  autoFocus?: boolean;
  /** Makes the thing. What it throws is shown under the field. */
  onSubmit: (name: string) => Promise<void>;
}> = ({ label, placeholder, submitLabel, autoFocus, onSubmit }) => {
  const id = useId();
  const [name, setName] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (!name.trim() || isSaving) return;

    setIsSaving(true);
    setError(null);
    try {
      await onSubmit(name.trim());
      setName("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "That did not work. Try again.");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <form onSubmit={(event) => void handleSubmit(event)}>
      <label htmlFor={id} className={FIELD_LABEL}>
        {label}
      </label>
      <div className="flex gap-2">
        <input
          id={id}
          type="text"
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            setError(null);
          }}
          placeholder={placeholder}
          autoComplete="off"
          autoFocus={autoFocus}
          disabled={isSaving}
          className="field"
        />
        <button
          type="submit"
          disabled={isSaving || !name.trim()}
          className={`${BUTTON_PRIMARY} md:h-auto`}
        >
          {isSaving ? "Creating…" : submitLabel}
        </button>
      </div>
      {error && (
        <p role="alert" className={`${ALERT} mt-3`}>
          {error}
        </p>
      )}
    </form>
  );
};

/** Things to open, one per line. */
export const OpenList = <T extends { id: string; name: string }>({
  label,
  items,
  noteOf,
  onOpen,
}: {
  label: string;
  items: readonly T[];
  noteOf?: (item: T) => string;
  onOpen: (item: T) => void;
}): React.ReactElement => (
  <ul aria-label={label} className="border-t border-line">
    {items.map((item) => (
      <li key={item.id} className="border-b border-line">
        <button
          type="button"
          onClick={() => onOpen(item)}
          className="flex min-h-12 w-full items-center justify-between gap-3 px-2 py-2 text-left transition-colors hover:bg-hover"
        >
          <span className="min-w-0 truncate font-medium">{item.name}</span>
          {noteOf && (
            <span className="shrink-0 text-[13px] text-ink-muted">{noteOf(item)}</span>
          )}
        </button>
      </li>
    ))}
  </ul>
);
