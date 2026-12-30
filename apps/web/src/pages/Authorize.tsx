import React, { useId, useState } from "react";
import { Check, X } from "lucide-react";

import { api } from "../api/api";
import { Gate } from "../components/Gate";
import { ALERT, BUTTON_PRIMARY, BUTTON_SECONDARY, FIELD_LABEL } from "../components/ui/controls";
import { useLoad } from "../hooks/useLoad";
import { readAuthorizationRequest } from "../services/authorization";
import type { Workspace } from "../types/api.types";

const messageOf = (error: unknown, fallback: string): string =>
  error instanceof Error && error.message ? error.message : fallback;

interface AuthorizeProps {
  workspaces: Workspace[];
  onHome: () => void;
  onUseAnotherAccount: () => void;
}

/** Asks the signed-in person whether an assistant such as Claude may act for them. */
export const Authorize: React.FC<AuthorizeProps> = ({
  workspaces,
  onHome,
  onUseAnotherAccount,
}) => {
  const id = useId();
  const [request] = useState(() => readAuthorizationRequest(window.location.search));
  const [workspaceId, setWorkspaceId] = useState(workspaces[0]?.id ?? "");
  const [isAllowing, setIsAllowing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const account = useLoad("account", () => api.getAccount());
  const asking = useLoad("asking", async () => (request ? api.readAuthorization(request) : null));

  const home = (
    <button type="button" onClick={onHome} className={BUTTON_SECONDARY}>
      Open DevForge
    </button>
  );

  if (!request || asking.error) {
    return (
      <Gate
        title="This cannot be connected"
        intro={
          request
            ? `${messageOf(asking.error, "DevForge could not check who asks.")} Nothing was allowed. Start again from the assistant.`
            : "Open this page from the assistant you want to connect."
        }
      >
        {home}
      </Gate>
    );
  }

  if (!asking.data || !account.data) {
    return (
      <Gate title="Connect an assistant">
        {account.error ? (
          <button type="button" onClick={account.reload} className={BUTTON_SECONDARY}>
            Try again
          </button>
        ) : (
          <p role="status" className="text-ink-muted">
            Checking who asks…
          </p>
        )}
      </Gate>
    );
  }

  const { clientName, shownAs, receiver, declineTo, isDemo } = asking.data;
  const anotherAccount = (
    <button
      type="button"
      onClick={onUseAnotherAccount}
      className="font-semibold text-ink underline decoration-accent decoration-2 underline-offset-4 hover:text-accent"
    >
      Use another account
    </button>
  );

  if (isDemo || workspaces.length === 0) {
    return (
      <Gate
        title={`Connect ${clientName}`}
        intro={
          isDemo
            ? "You are in a demo account. It is deleted within a day, so nothing can be connected to it."
            : "You have no workspace yet. Create one in DevForge, then connect again from the assistant."
        }
      >
        <div className="flex flex-wrap items-center gap-4">
          {home}
          {anotherAccount}
        </div>
      </Gate>
    );
  }

  const allow = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (isAllowing) return;
    setIsAllowing(true);
    setError(null);
    try {
      const { continueTo } = await api.allowAssistant(workspaceId, request);
      // Stays busy: the browser is on its way back to the assistant.
      window.location.assign(continueTo);
    } catch (err) {
      setError(messageOf(err, "This could not be allowed. Try again."));
      setIsAllowing(false);
    }
  };

  return (
    <Gate title={`Let ${clientName} work for you?`}>
      <form onSubmit={(event) => void allow(event)}>
        <p className="mb-6 text-ink-secondary [overflow-wrap:anywhere]">
          You are {account.data.displayName} ({account.data.email}). {anotherAccount}
        </p>

        <label htmlFor={id} className={FIELD_LABEL}>
          In which workspace?
        </label>
        <select
          id={id}
          value={workspaceId}
          onChange={(event) => setWorkspaceId(event.target.value)}
          disabled={isAllowing}
          className="field h-11"
        >
          {workspaces.map((workspace) => (
            <option key={workspace.id} value={workspace.id}>
              {workspace.name}
            </option>
          ))}
        </select>

        <ul className="mt-6 space-y-2">
          {[
            "See everything in this workspace",
            "Add and change projects, items, comments, notes and proposed decisions, as far as you may",
          ].map((line) => (
            <li key={line} className="flex gap-2.5">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-cool" aria-hidden="true" />
              {line}
            </li>
          ))}
          <li className="flex gap-2.5 text-ink-secondary">
            <X className="mt-0.5 h-4 w-4 shrink-0 text-ink-muted" aria-hidden="true" />
            It cannot delete anything, invite people or see your password
          </li>
        </ul>

        <p className="mt-6 text-[13px] text-ink-muted">
          Everyone in the workspace sees what it does as done by you through {shownAs}. The
          answer goes to {receiver}. Allow it only if you just started this yourself: the name
          “{clientName}” is what the program calls itself.
        </p>

        {error && (
          <p role="alert" className={`${ALERT} mt-4`}>
            {error}
          </p>
        )}

        <div className="mt-6 flex gap-2">
          <button
            type="submit"
            disabled={isAllowing}
            className={`${BUTTON_PRIMARY} h-11 flex-1 md:h-11`}
          >
            {isAllowing ? "Connecting…" : "Allow"}
          </button>
          <button
            type="button"
            disabled={isAllowing}
            onClick={() => window.location.assign(declineTo)}
            className={`${BUTTON_SECONDARY} h-11 flex-1 md:h-11`}
          >
            Do not allow
          </button>
        </div>
      </form>
    </Gate>
  );
};
