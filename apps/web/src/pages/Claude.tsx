import React, { useEffect, useId, useState } from "react";
import { CircleCheck } from "lucide-react";

import { api } from "../api/api";
import { CopyField } from "../components/ui/CopyField";
import { ListSection } from "../components/ui/ListSection";
import {
  ALERT,
  BUTTON_DANGER,
  BUTTON_PRIMARY,
  BUTTON_QUIET,
  BUTTON_SECONDARY,
  FIELD_LABEL,
} from "../components/ui/controls";
import { useLoad } from "../hooks/useLoad";
import { claudeCodeCommand } from "../services/account";
import { formatWhen } from "../services/activity-labels";
import type { AccessKey, Workspace } from "../types/api.types";

const messageOf = (error: unknown, fallback: string): string =>
  error instanceof Error && error.message ? error.message : fallback;

/** How often to look whether Claude has called with the new key, and for how long. */
const LOOK_EVERY_MS = 4_000;
const LOOK_FOR_MS = 15 * 60_000;

/** Connecting Claude Code to this workspace, and nothing else. */
export const Claude: React.FC<{ workspace: Workspace }> = ({ workspace }) => {
  const account = useLoad("account", () => api.getAccount());
  const keys = useLoad("access-keys", () => api.listAccessKeys());
  const [created, setCreated] = useState<{ id: string; key: string } | null>(null);
  const [wantsAnother, setWantsAnother] = useState(false);

  const createdKey = keys.data?.find(({ id }) => id === created?.id);
  const isWaiting = created !== null && !createdKey?.lastUsedAt;
  const isConnected = keys.data?.some(
    ({ workspaceId, lastUsedAt }) => workspaceId === workspace.id && lastUsedAt,
  );

  const { reload } = keys;
  useEffect(() => {
    if (!isWaiting) return;
    const until = Date.now() + LOOK_FOR_MS;
    const timer = setInterval(() => {
      if (Date.now() > until) clearInterval(timer);
      else if (!document.hidden) reload();
    }, LOOK_EVERY_MS);
    return () => clearInterval(timer);
  }, [isWaiting, reload]);

  const content = (): React.ReactNode => {
    // While it waits, one answer that did not come must not take the command away.
    if ((account.error && !account.data) || (keys.error && !created)) {
      return (
        <div role="alert">
          <p className="mb-4 text-ink-secondary">This page could not be loaded.</p>
          <button
            type="button"
            onClick={() => {
              account.reload();
              keys.reload();
            }}
            className={BUTTON_SECONDARY}
          >
            Try again
          </button>
        </div>
      );
    }
    if (!account.data || (!keys.data && !created)) {
      return (
        <p role="status" className="text-ink-muted">
          Loading…
        </p>
      );
    }
    if (account.data.isDemo) {
      return (
        <p className="max-w-[60ch] text-ink-secondary">
          This is a demo account. It is deleted a day after it was made, so it cannot be
          connected to Claude. With an account of your own, you find the steps here.
        </p>
      );
    }
    return (
      <div className="space-y-10">
        {isConnected && !isWaiting && !wantsAnother ? (
          <Connected
            workspaceName={workspace.name}
            onConnectAnother={() => {
              setCreated(null);
              setWantsAnother(true);
            }}
          />
        ) : (
          <Steps
            workspace={workspace}
            created={created}
            hadKeys={(keys.data ?? []).some(({ id }) => id !== created?.id)}
            onCreated={(key) => {
              setCreated(key);
              setWantsAnother(false);
              keys.reload();
            }}
          />
        )}
        {keys.data && keys.data.length > 0 && (
          <Keys
            keys={keys.data}
            onDeleted={(id) => {
              if (id === created?.id) setCreated(null);
              keys.reload();
            }}
          />
        )}
      </div>
    );
  };

  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="hidden min-h-14 shrink-0 items-center border-b border-line px-6 pt-3 md:flex">
        <h1 className="font-display text-xl">Connect Claude</h1>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6 md:px-6 md:py-8">
        <div className="max-w-[640px]">{content()}</div>
      </div>
    </main>
  );
};

const Connected: React.FC<{ workspaceName: string; onConnectAnother: () => void }> = ({
  workspaceName,
  onConnectAnother,
}) => (
  <section>
    <h2 className="flex items-center gap-2.5 font-display text-2xl">
      <CircleCheck className="h-6 w-6 shrink-0 text-cool" aria-hidden="true" />
      Claude is connected
    </h2>
    <p className="mt-3 text-ink-secondary">
      Start Claude Code in a project's folder and say what you need, such as:
    </p>
    <ul className="mt-3 space-y-1.5">
      <li>“Where did I leave the checkout project?”</li>
      <li>“Add a bug: the timer drifts. High priority, and mine.”</li>
      <li>“I am stopping for today. Write down where we are.”</li>
    </ul>
    <p className="mt-4 text-[13px] text-ink-muted [overflow-wrap:anywhere]">
      If Claude Code was open already, close it and start it again. It can do what you can do in{" "}
      {workspaceName}, but it cannot delete anything or invite people.
    </p>
    <button type="button" onClick={onConnectAnother} className={`${BUTTON_SECONDARY} mt-5`}>
      Connect another computer
    </button>
  </section>
);

const Step: React.FC<{ number: number; title: string; children: React.ReactNode }> = ({
  number,
  title,
  children,
}) => (
  <li className="flex gap-4 border-t border-line py-6">
    <span aria-hidden="true" className="w-5 shrink-0 font-display text-xl text-accent">
      {number}
    </span>
    <div className="min-w-0 flex-1">
      <h3 className="mb-2 font-semibold">{title}</h3>
      {children}
    </div>
  </li>
);

/**
 * The key is on screen only until the page is left, and is never stored in the browser.
 */
const Steps: React.FC<{
  workspace: Workspace;
  created: { id: string; key: string } | null;
  hadKeys: boolean;
  onCreated: (created: { id: string; key: string }) => void;
}> = ({ workspace, created, hadKeys, onCreated }) => {
  const id = useId();
  const [name, setName] = useState("My laptop");
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const create = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (isBusy || !name.trim()) return;
    setIsBusy(true);
    setError(null);
    try {
      onCreated(await api.createAccessKey(workspace.id, name.trim()));
    } catch (err) {
      setError(messageOf(err, "The command could not be made."));
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <section>
      <h2 className="font-display text-2xl">Let Claude keep this workspace up to date</h2>
      <p className="mb-6 mt-3 text-ink-secondary">
        You need{" "}
        <a
          href="https://claude.com/product/claude-code"
          target="_blank"
          rel="noreferrer"
          className="text-ink underline underline-offset-2"
        >
          Claude Code
        </a>{" "}
        on your computer. You do this once, and it works in all your projects' folders.
      </p>
      <ol className="border-b border-line">
        <Step number={1} title="Get your command">
          {created ? (
            <CopyField
              label="Your command"
              value={claudeCodeCommand(window.location.origin, created.key)}
              isSecret
              hint="It holds your key, which is shown only until you leave this page. Treat it like a password."
            />
          ) : (
            <form onSubmit={(event) => void create(event)}>
              <label htmlFor={id} className={FIELD_LABEL}>
                Which computer is it for?
              </label>
              <div className="flex flex-wrap gap-2">
                <input
                  id={id}
                  type="text"
                  maxLength={60}
                  autoComplete="off"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  disabled={isBusy}
                  className="field min-w-[10rem] flex-1"
                />
                <button type="submit" disabled={isBusy || !name.trim()} className={BUTTON_PRIMARY}>
                  {isBusy ? "Making it…" : "Make my command"}
                </button>
              </div>
              {error && (
                <p role="alert" className={`mt-3 ${ALERT}`}>
                  {error}
                </p>
              )}
            </form>
          )}
        </Step>
        <Step number={2} title="Run it in a new terminal">
          <p className="text-ink-secondary">
            Open PowerShell on Windows, or Terminal on a Mac. Paste the command and press Enter. Do
            not paste it into the chat with Claude.
          </p>
          {hadKeys && (
            <p className="mt-2 text-[13px] text-ink-muted">
              If it says that devforge already exists, run{" "}
              <code className="text-ink-secondary">claude mcp remove --scope user devforge</code>{" "}
              first.
            </p>
          )}
        </Step>
        <Step number={3} title="Check that it works">
          <CopyField label="Run this in the same terminal" value="claude mcp list" />
          <p role="status" className="mt-3 text-[13px] text-ink-secondary">
            {created
              ? "Waiting for Claude to call. This page changes by itself when it does."
              : "This page then says that Claude is connected."}
          </p>
        </Step>
      </ol>
    </section>
  );
};

const Keys: React.FC<{ keys: AccessKey[]; onDeleted: (id: string) => void }> = ({
  keys,
  onDeleted,
}) => {
  const [confirming, setConfirming] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const remove = async (id: string): Promise<void> => {
    setIsBusy(true);
    setError(null);
    try {
      await api.deleteAccessKey(id);
      setConfirming(null);
      onDeleted(id);
    } catch (err) {
      setError(messageOf(err, "The key could not be deleted."));
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <div>
      <ListSection title="Your keys" hint="Delete one, and the computer that uses it is disconnected.">
        {keys.map((key) => (
          <li key={key.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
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
                  onClick={() => void remove(key.id)}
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
      </ListSection>
      {error && (
        <p role="alert" className={`mt-3 ${ALERT}`}>
          {error}
        </p>
      )}
    </div>
  );
};
