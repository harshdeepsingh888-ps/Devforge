import React, { useId, useState } from "react";

import { api } from "../../api/api";
import { useLoad } from "../../hooks/useLoad";
import {
  MIN_PASSWORD_LENGTH,
  passwordChangedMessage,
  passwordProblem,
} from "../../services/account";
import type { Account } from "../../types/api.types";
import { ALERT, BUTTON_PRIMARY, BUTTON_SECONDARY, FIELD_LABEL } from "../ui/controls";

const messageOf = (error: unknown, fallback: string): string =>
  error instanceof Error && error.message ? error.message : fallback;

/** A person's own settings, the same in every workspace. */
export const AccountPanel: React.FC<{ onRenamed: () => void }> = ({ onRenamed }) => {
  const { data, error, reload, setData } = useLoad("account", () => api.getAccount());

  if (error) {
    return (
      <div role="alert">
        <p className="mb-4 text-ink-secondary">Your account could not be loaded.</p>
        <button type="button" onClick={reload} className={BUTTON_SECONDARY}>
          Try again
        </button>
      </div>
    );
  }
  if (!data) {
    return (
      <p role="status" className="text-ink-muted">
        Loading your account…
      </p>
    );
  }

  return (
    <div className="space-y-8">
      <NameForm
        account={data}
        onSaved={(account) => {
          setData(account);
          onRenamed();
        }}
      />
      {data.isDemo ? (
        <p className="border-t border-line pt-6 text-[13px] text-ink-muted">
          This is a demo account. It is deleted a day after it was made, so it has no
          password to change.
        </p>
      ) : (
        <PasswordForm email={data.email} />
      )}
    </div>
  );
};

const NameForm: React.FC<{ account: Account; onSaved: (account: Account) => void }> = ({
  account,
  onSaved,
}) => {
  const id = useId();
  const [name, setName] = useState(account.displayName);
  const [isSaving, setIsSaving] = useState(false);
  const [isSaved, setIsSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isChanged = name.trim() !== "" && name.trim() !== account.displayName;

  const handleSubmit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (!isChanged || isSaving) return;

    setIsSaving(true);
    setError(null);
    try {
      const saved = await api.renameAccount(name.trim());
      setName(saved.displayName);
      setIsSaved(true);
      onSaved(saved);
    } catch (err) {
      setError(messageOf(err, "Your name could not be saved."));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
      <div>
        <p className={FIELD_LABEL}>Email</p>
        <p className="[overflow-wrap:anywhere]">{account.email}</p>
      </div>
      <div>
        <label htmlFor={id} className={FIELD_LABEL}>
          Your name
        </label>
        <input
          id={id}
          type="text"
          required
          maxLength={80}
          autoComplete="name"
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            setIsSaved(false);
            setError(null);
          }}
          disabled={isSaving}
          className="field"
        />
        <p className="mt-1.5 text-[13px] text-ink-muted">
          Shown to everyone you share a workspace with.
        </p>
      </div>
      {error && (
        <p role="alert" className={ALERT}>
          {error}
        </p>
      )}
      <div className="flex items-center gap-3">
        <button type="submit" disabled={!isChanged || isSaving} className={BUTTON_PRIMARY}>
          {isSaving ? "Saving…" : "Save name"}
        </button>
        <p role="status" className="text-[13px] font-medium text-cool">
          {isSaved ? "Saved" : ""}
        </p>
      </div>
    </form>
  );
};

const EMPTY = { current: "", next: "", repeated: "" };

const PasswordForm: React.FC<{ email: string }> = ({ email }) => {
  const id = useId();
  const [isOpen, setIsOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [isSaving, setIsSaving] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (isSaving) return;

    const problem = passwordProblem(form);
    setDone(null);
    setError(problem);
    if (problem) return;

    setIsSaving(true);
    try {
      const ended = await api.changePassword(form.current, form.next);
      setForm(EMPTY);
      setDone(
        passwordChangedMessage(ended.endedSessions, ended.deletedKeys + ended.endedConnections),
      );
    } catch (err) {
      setError(messageOf(err, "Your password could not be changed."));
    } finally {
      setIsSaving(false);
    }
  };

  const field = (
    part: keyof typeof EMPTY,
    label: string,
    autoComplete: "current-password" | "new-password",
    hint?: string,
  ): React.ReactNode => (
    <div>
      <label htmlFor={`${id}-${part}`} className={FIELD_LABEL}>
        {label}
      </label>
      <input
        id={`${id}-${part}`}
        type="password"
        // The button that was pressed is gone.
        autoFocus={part === "current"}
        required
        maxLength={128}
        autoComplete={autoComplete}
        aria-describedby={hint && `${id}-${part}-hint`}
        value={form[part]}
        onChange={(event) => {
          setForm((current) => ({ ...current, [part]: event.target.value }));
          setDone(null);
          setError(null);
        }}
        disabled={isSaving}
        className="field"
      />
      {hint && (
        <p id={`${id}-${part}-hint`} className="mt-1.5 text-[13px] text-ink-muted">
          {hint}
        </p>
      )}
    </div>
  );

  if (!isOpen) {
    return (
      <div className="border-t border-line pt-6">
        <p className={FIELD_LABEL}>Password</p>
        <button type="button" onClick={() => setIsOpen(true)} className={BUTTON_SECONDARY}>
          Change password…
        </button>
      </div>
    );
  }

  return (
    <form
      onSubmit={(event) => void handleSubmit(event)}
      aria-labelledby={`${id}-title`}
      className="space-y-4 border-t border-line pt-6"
    >
      <h3 id={`${id}-title`} className="font-semibold">
        Change password
      </h3>
      {/* Tells a password manager which login this is. */}
      <input type="text" name="username" autoComplete="username" value={email} readOnly hidden />
      {field("current", "Current password", "current-password")}
      {field("next", "New password", "new-password", `At least ${MIN_PASSWORD_LENGTH} characters.`)}
      {field("repeated", "New password again", "new-password")}
      {error && (
        <p role="alert" className={ALERT}>
          {error}
        </p>
      )}
      <p role="status" className={done ? "text-[13px] font-medium text-cool" : "sr-only"}>
        {done}
      </p>
      <button
        type="submit"
        disabled={isSaving || !form.current || !form.next || !form.repeated}
        className={BUTTON_SECONDARY}
      >
        {isSaving ? "Changing…" : "Change password"}
      </button>
    </form>
  );
};
