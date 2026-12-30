import React, { useId, useState } from "react";

import { api } from "../../api/api";
import type { useLoad } from "../../hooks/useLoad";
import { claudeCodeCommand } from "../../services/account";
import { formatWhen } from "../../services/activity-labels";
import type { AccessKey } from "../../types/api.types";
import { CopyField } from "../ui/CopyField";
import { ALERT, BUTTON_DANGER, BUTTON_QUIET, BUTTON_SECONDARY, FIELD_LABEL } from "../ui/controls";

const messageOf = (error: unknown, fallback: string): string =>
  error instanceof Error && error.message ? error.message : fallback;

/**
 * Makes a key for Claude Code and shows the command that uses it. The key is on
 * screen only until this closes, and is never stored in the browser.
 */
export const ConnectClaude: React.FC<{
  workspace: { id: string; name: string };
  keys: ReturnType<typeof useLoad<AccessKey[]>>;
}> = ({ workspace, keys }) => {
  const id = useId();
  const [name, setName] = useState("");
  const [isBusy, setIsBusy] = useState(false);
  const [created, setCreated] = useState<{ id: string; key: string } | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (work: () => Promise<void>, fallback: string): Promise<void> => {
    setIsBusy(true);
    setError(null);
    try {
      await work();
      keys.reload();
    } catch (err) {
      setError(messageOf(err, fallback));
    } finally {
      setIsBusy(false);
    }
  };

  const create = (event: React.FormEvent): void => {
    event.preventDefault();
    if (isBusy || !name.trim()) return;
    void run(async () => {
      setCreated(await api.createAccessKey(workspace.id, name.trim()));
      setName("");
    }, "The key could not be created.");
  };

  const remove = (key: AccessKey): void =>
    void run(async () => {
      await api.deleteAccessKey(key.id);
      setConfirming(null);
      if (created?.id === key.id) setCreated(null);
    }, "The key could not be deleted.");

  return (
    <section aria-labelledby={`${id}-title`} className="border-t border-line pt-6">
      <h3 id={`${id}-title`} className="font-semibold">
        Connect Claude
      </h3>
      <p className="mt-1.5 text-ink-secondary">
        Tell Claude Code what you need, and it adds and updates the work here for you. It
        can do what you can do in{" "}
        <span className="font-medium text-ink [overflow-wrap:anywhere]">{workspace.name}</span>,
        but it cannot delete anything or invite people.
      </p>

      {created ? (
        <div className="mt-4 space-y-3">
          <CopyField
            key={created.id}
            label="Run this once in a terminal"
            value={claudeCodeCommand(window.location.origin, created.key)}
            isSecret
            hint="It holds your key, which is shown only now. Treat it like a password."
          />
          <p className="text-[13px] text-ink-secondary">
            Then start Claude Code anew in your project’s folder: one that is open already does
            not know DevForge yet. Ask, for example: “Look at this repository and add what is
            left to do to DevForge.”
          </p>
          <button type="button" onClick={() => setCreated(null)} className={BUTTON_SECONDARY}>
            Done
          </button>
        </div>
      ) : (
        <form onSubmit={create} className="mt-4">
          <label htmlFor={`${id}-name`} className={FIELD_LABEL}>
            Name for a new key
          </label>
          <div className="flex gap-2">
            <input
              id={`${id}-name`}
              type="text"
              maxLength={60}
              autoComplete="off"
              placeholder="My laptop"
              value={name}
              onChange={(event) => setName(event.target.value)}
              disabled={isBusy}
              className="field min-w-0 flex-1"
            />
            <button
              type="submit"
              disabled={isBusy || !name.trim()}
              className={BUTTON_SECONDARY}
            >
              Create key
            </button>
          </div>
        </form>
      )}

      {error && (
        <p role="alert" className={`mt-3 ${ALERT}`}>
          {error}
        </p>
      )}
      {keys.error ? (
        <p role="alert" className="mt-4 text-[13px] text-danger">
          Your keys could not be loaded.{" "}
          <button type="button" onClick={keys.reload} className="underline">
            Try again
          </button>
        </p>
      ) : null}

      {keys.data && keys.data.length > 0 && (
        <ul aria-label="Your keys" className="mt-4 divide-y divide-line-soft">
          {keys.data.map((key) => (
            <li key={key.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div className="min-w-0 [overflow-wrap:anywhere]">
                <p>{key.name}</p>
                <p className="text-[13px] text-ink-muted">
                  {key.workspaceName} ·{" "}
                  {key.lastUsedAt ? `used ${formatWhen(key.lastUsedAt)}` : "not used yet"}
                </p>
              </div>
              {confirming === key.id ? (
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => setConfirming(null)}
                    className={BUTTON_SECONDARY}
                  >
                    Keep
                  </button>
                  <button
                    type="button"
                    autoFocus
                    disabled={isBusy}
                    onClick={() => remove(key)}
                    className={BUTTON_DANGER}
                  >
                    Delete key
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  aria-label={`Delete the key ${key.name}`}
                  onClick={() => setConfirming(key.id)}
                  className={BUTTON_QUIET}
                >
                  Delete
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};
