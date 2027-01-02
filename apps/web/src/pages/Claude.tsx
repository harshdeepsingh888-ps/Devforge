import React, { useEffect, useId, useState } from "react";
import { ChevronRight, CircleCheck } from "lucide-react";

import { api } from "../api/api";
import { CopyField } from "../components/ui/CopyField";
import { ListSection } from "../components/ui/ListSection";
import {
  ALERT,
  BUTTON_DANGER,
  BUTTON_QUIET,
  BUTTON_SECONDARY,
  FIELD_LABEL,
} from "../components/ui/controls";
import { useLoad } from "../hooks/useLoad";
import { formatWhen } from "../services/activity-labels";
import {
  ASSISTANTS,
  GEMINI_SIGN_IN,
  assistantAddress,
  assistantLabel,
  claudeKeyCommand,
  keyHeader,
  signInCommand,
  type AssistantKind,
} from "../services/assistants";
import type { AccessKey, AssistantConnection, Workspace } from "../types/api.types";

const messageOf = (error: unknown, fallback: string): string =>
  error instanceof Error && error.message ? error.message : fallback;

/** How often to look whether an assistant has arrived, and for how long. */
const LOOK_EVERY_MS = 4_000;
const LOOK_FOR_MS = 15 * 60_000;

interface Access {
  /** Null where this DevForge cannot let anyone sign in. */
  connections: AssistantConnection[] | null;
  keys: AccessKey[];
}

/** Those that let an assistant into this workspace, and that it has come with. */
const arrivedIn = (
  workspaceId: string,
  { connections, keys }: Access,
): (AssistantConnection | AccessKey)[] =>
  [...(connections ?? []), ...keys.filter(({ lastUsedAt }) => lastUsedAt)].filter(
    (access) => access.workspaceId === workspaceId,
  );

/** Connecting an assistant to this workspace, and nothing else. */
export const Claude: React.FC<{ workspace: Workspace }> = ({ workspace }) => {
  const account = useLoad("account", () => api.getAccount());
  const access = useLoad("access", async (): Promise<Access> => {
    const [connections, keys] = await Promise.all([api.listConnections(), api.listAccessKeys()]);
    return { connections, keys };
  });
  // An answer that did not come while waiting must not take the steps away.
  const [latest, setLatest] = useState<Access | null>(null);
  useEffect(() => {
    if (access.data) setLatest(access.data);
  }, [access.data]);
  const shown = access.data ?? latest;

  /** Who was here already when "Connect another" was pressed. */
  const [known, setKnown] = useState<string[] | null>(null);
  const arrived = shown ? arrivedIn(workspace.id, shown) : [];
  const [newest] = arrived
    .filter(({ id }) => !known?.includes(id))
    .sort((one, other) => other.createdAt.localeCompare(one.createdAt));
  const isConnected = newest !== undefined;
  const isDemo = account.data?.isDemo ?? true;
  const isWaiting = shown !== null && !isConnected && !isDemo;

  const { reload } = access;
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
    if ((account.error && !account.data) || (access.error && !shown)) {
      return (
        <div role="alert">
          <p className="mb-4 text-ink-secondary">This page could not be loaded.</p>
          <button
            type="button"
            onClick={() => {
              account.reload();
              access.reload();
            }}
            className={BUTTON_SECONDARY}
          >
            Try again
          </button>
        </div>
      );
    }
    if (!account.data || !shown) {
      return (
        <p role="status" className="text-ink-muted">
          Loading…
        </p>
      );
    }
    if (isDemo) {
      return (
        <p className="max-w-[60ch] text-ink-secondary">
          This is a demo account. It is deleted a day after it was made, so it cannot be
          connected to an assistant. With an account of your own, you find the steps here.
        </p>
      );
    }
    return (
      <div className="space-y-10">
        {isConnected ? (
          <Connected
            // A key does not say who uses it.
            name={"clientName" in newest ? assistantLabel(newest.clientName) : "Your assistant"}
            workspaceName={workspace.name}
            onConnectAnother={() => setKnown(arrived.map(({ id }) => id))}
          />
        ) : (
          <Steps
            workspace={workspace}
            canSignIn={shown.connections !== null}
            wasSetUp={shown.keys.length > 0 || (shown.connections?.length ?? 0) > 0}
            onKeyCreated={reload}
          />
        )}
        <AccessList access={shown} onEnded={reload} />
      </div>
    );
  };

  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="hidden min-h-14 shrink-0 items-center border-b border-line px-6 pt-3 md:flex">
        <h1 className="font-display text-xl">Connect an assistant</h1>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6 md:px-6 md:py-8">
        <div className="max-w-[640px]">{content()}</div>
      </div>
    </main>
  );
};

const Connected: React.FC<{
  name: string;
  workspaceName: string;
  onConnectAnother: () => void;
}> = ({
  name,
  workspaceName,
  onConnectAnother,
}) => (
  <section>
    <h2 className="flex items-center gap-2.5 font-display text-2xl [overflow-wrap:anywhere]">
      <CircleCheck className="h-6 w-6 shrink-0 text-cool" aria-hidden="true" />
      {name} is connected
    </h2>
    <p className="mt-3 text-ink-secondary">
      Start it in a project's folder and say what you need, such as:
    </p>
    <ul className="mt-3 space-y-1.5">
      <li>“Where did I leave the checkout project?”</li>
      <li>“Add a bug: the timer drifts. High priority, and mine.”</li>
      <li>“CR-4, CR-7 and CR-9 are finished. Move them to Done.”</li>
      <li>“I am stopping for today. Write down where we are.”</li>
    </ul>
    <p className="mt-4 text-[13px] text-ink-muted [overflow-wrap:anywhere]">
      If it was open already, close it and start it again. It can do what you can do in{" "}
      {workspaceName}, but it cannot delete anything or invite people.
    </p>
    <button type="button" onClick={onConnectAnother} className={`${BUTTON_SECONDARY} mt-5`}>
      Connect another
    </button>
  </section>
);

/** Those the steps can set up with a key, where nobody can sign in. */
const TAKES_KEY = new Set<AssistantKind>(["claude", "other"]);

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

const Steps: React.FC<{
  workspace: Workspace;
  canSignIn: boolean;
  /** Claude Code may hold an older entry of the same name, and does not replace it. */
  wasSetUp: boolean;
  onKeyCreated: () => void;
}> = ({ workspace, canSignIn, wasSetUp, onKeyCreated }) => {
  const { origin } = window.location;
  const [kind, setKind] = useState<AssistantKind>("claude");
  const label = ASSISTANTS.find((assistant) => assistant.kind === kind)?.label;
  const allow = (
    <>
      <p className="text-ink-secondary [overflow-wrap:anywhere]">
        Your browser opens DevForge. Choose the workspace {workspace.name} and press Allow.
      </p>
      <p role="status" className="mt-2 text-[13px] text-ink-muted">
        Waiting for it. This page changes by itself when it is connected.
      </p>
    </>
  );
  const address = (
    <div className="mb-3">
      <CopyField label="Address" value={assistantAddress(origin)} />
    </div>
  );
  const removeFirst = wasSetUp && (
    <p className="mt-3 text-[13px] text-ink-muted">
      If it says that devforge already exists, run{" "}
      <code className="text-ink-secondary">claude mcp remove --scope user devforge</code> and then
      the command again.
    </p>
  );

  return (
    <section>
      <h2 className="font-display text-2xl">Let an assistant keep this workspace up to date</h2>
      <p className="mb-5 mt-3 text-ink-secondary">
        You do this once, and it works in all your projects' folders. Each assistant starts from
        what the one before it left here.
      </p>
      <div role="group" aria-label="Which assistant?" className="mb-6 flex flex-wrap gap-x-5 text-sm">
        {ASSISTANTS.filter(({ kind }) => canSignIn || TAKES_KEY.has(kind)).map(
          ({ kind: option, label: name }) => (
            <button
              key={option}
              type="button"
              aria-pressed={option === kind}
              onClick={() => setKind(option)}
              className={`h-10 border-b-2 px-0.5 transition-colors ${
                option === kind
                  ? "border-ink font-semibold text-ink"
                  : "border-transparent text-ink-muted hover:text-ink"
              }`}
            >
              {name}
            </button>
          ),
        )}
      </div>
      {!canSignIn ? (
        <div className="border-t border-line pt-6">
          {kind === "other" && address}
          <KeyForm key={kind} kind={kind} workspace={workspace} onCreated={onKeyCreated} />
          {kind === "claude" && removeFirst}
        </div>
      ) : kind === "other" ? (
        <>
          <ol className="border-b border-line">
            <Step number={1} title="Give it this address">
              {address}
              <p className="text-[13px] text-ink-muted">
                In its settings for MCP servers, as a remote server over HTTP.
              </p>
            </Step>
            <Step number={2} title="Sign in, and press Allow">
              {allow}
            </Step>
          </ol>
          <More title="If it cannot sign in, or is refused">
            <p className="mb-4 text-ink-secondary">
              DevForge lets in assistants that run on your own computer. One that signs in through
              its maker's website, such as Antigravity, needs a key instead.
            </p>
            <KeyForm key={kind} kind={kind} workspace={workspace} onCreated={onKeyCreated} />
          </More>
        </>
      ) : (
        <>
          <ol className="border-b border-line">
            <Step number={1} title="Run this in a new terminal">
              <CopyField
                key={kind}
                label="PowerShell on Windows, Terminal on a Mac"
                value={signInCommand(kind, origin)}
                hint={`Not in the chat with the assistant. It needs ${label} on your computer.`}
              />
              {kind === "claude" && removeFirst}
            </Step>
            {kind === "gemini" && (
              <Step number={2} title="Start Gemini CLI and type this">
                <CopyField label="In its chat" value={GEMINI_SIGN_IN} />
              </Step>
            )}
            <Step number={kind === "gemini" ? 3 : 2} title="Press Allow">
              {allow}
            </Step>
          </ol>
          {kind !== "claude" && (
            <p className="mt-4 text-[13px] text-ink-muted">
              These steps follow the source code of {label}, but were not tried with it yet. If
              they fail, choose “Another one”.
            </p>
          )}
          {kind === "claude" && (
            <>
              <More title="In the Claude app or on claude.ai">
                <p className="mb-3 text-ink-secondary">
                  Open Settings, then Connectors, and add a custom connector with this address.
                  Then connect it and press Allow.
                </p>
                <CopyField label="Address" value={assistantAddress(origin)} />
              </More>
              <More title="With an access key, without a browser">
                <KeyForm kind={kind} workspace={workspace} onCreated={onKeyCreated} />
              </More>
            </>
          )}
        </>
      )}
    </section>
  );
};

const More: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <details className="group border-b border-line">
    <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 text-ink-secondary transition-colors hover:text-ink [&::-webkit-details-marker]:hidden">
      <ChevronRight
        className="h-4 w-4 shrink-0 transition-transform group-open:rotate-90"
        aria-hidden="true"
      />
      {title}
    </summary>
    <div className="pb-6 pl-6">{children}</div>
  </details>
);

/** The key is on screen only until the page is left, and is never stored in the browser. */
const KeyForm: React.FC<{
  kind: AssistantKind;
  workspace: Workspace;
  onCreated: () => void;
}> = ({
  kind,
  workspace,
  onCreated,
}) => {
  const id = useId();
  const [name, setName] = useState("My laptop");
  const [key, setKey] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const create = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (isBusy || !name.trim()) return;
    setIsBusy(true);
    setError(null);
    try {
      setKey((await api.createAccessKey(workspace.id, name.trim())).key);
      onCreated();
    } catch (err) {
      setError(messageOf(err, "The key could not be made."));
    } finally {
      setIsBusy(false);
    }
  };

  if (key) {
    return (
      <CopyField
        {...(kind === "claude"
          ? {
              label: "Run this in a new terminal, then claude mcp list",
              value: claudeKeyCommand(window.location.origin, key),
            }
          : { label: "Header to send along", value: keyHeader(key) })}
        isSecret
        hint="It holds your key, which is shown only until you leave this page. Treat it like a password."
      />
    );
  }
  return (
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
        <button type="submit" disabled={isBusy || !name.trim()} className={BUTTON_SECONDARY}>
          {isBusy ? "Making it…" : kind === "claude" ? "Make my command" : "Make a key"}
        </button>
      </div>
      {error && (
        <p role="alert" className={`mt-3 ${ALERT}`}>
          {error}
        </p>
      )}
    </form>
  );
};

/** Everything that may act for this person, in any workspace, and the way to end it. */
const AccessList: React.FC<{ access: Access; onEnded: () => void }> = ({
  access: { connections, keys },
  onEnded,
}) => {
  const [confirming, setConfirming] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const rows = [
    ...(connections ?? []).map((connection) => ({
      ...connection,
      name: connection.clientName,
      end: () => api.endConnection(connection.id),
    })),
    ...keys.map((key) => ({
      ...key,
      name: `Access key “${key.name}”`,
      end: () => api.deleteAccessKey(key.id),
    })),
  ];
  if (rows.length === 0) return null;

  const end = async (row: (typeof rows)[number]): Promise<void> => {
    setIsBusy(true);
    setError(null);
    try {
      await row.end();
      setConfirming(null);
      onEnded();
    } catch (err) {
      setError(messageOf(err, "It could not be disconnected."));
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <div>
      <ListSection
        title="May work for you"
        hint="Only you see this list. Whatever you disconnect stops working at once."
      >
        {rows.map((row) => (
          <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
            <div className="min-w-0 [overflow-wrap:anywhere]">
              <p>{row.name}</p>
              <p className="text-[13px] text-ink-muted">
                {row.workspaceName} ·{" "}
                {row.lastUsedAt ? `used ${formatWhen(row.lastUsedAt)}` : "not used yet"}
              </p>
            </div>
            {confirming === row.id ? (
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
                  onClick={() => void end(row)}
                  className={BUTTON_DANGER}
                >
                  Disconnect
                </button>
              </div>
            ) : (
              <button
                type="button"
                aria-label={`Disconnect ${row.name}`}
                onClick={() => setConfirming(row.id)}
                className={BUTTON_QUIET}
              >
                Disconnect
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
