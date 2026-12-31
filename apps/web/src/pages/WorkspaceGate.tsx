import React, { useEffect, useState } from "react";

import { api } from "../api/api";
import { Gate } from "../components/Gate";
import { NameForm, OpenList } from "../components/NameForm";
import {
  ALERT,
  BUTTON_PRIMARY,
  BUTTON_QUIET,
  BUTTON_SECONDARY,
  FIELD_LABEL,
} from "../components/ui/controls";
import { extractInvitationToken } from "../services/invitations";
import { roleLabel } from "../services/labels";
import type { InvitationPreview, Workspace } from "../types/api.types";

interface WorkspaceGateProps {
  workspaces: Workspace[];
  /** Token taken from an opened invite link; owned by App so it survives this gate remounting. */
  initialInvitationToken?: string | null;
  /** When given, the mark leads to the landing page. */
  onHome?: () => void;
  onSelectWorkspace: (workspace: Workspace) => void;
  onWorkspaceCreated: (workspace: Workspace) => void;
  onWorkspaceJoined: (workspace: Workspace) => void;
  onLogout: () => void | Promise<void>;
}

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

/**
 * Invitee side of invitations: paste a link or token, preview the
 * workspace and role, then accept. When App was opened through an invite
 * link it passes the token in, and the preview loads automatically.
 */
const JoinByInvitation: React.FC<{
  initialToken?: string | null;
  onWorkspaceJoined: (workspace: Workspace) => void;
}> = ({ initialToken, onWorkspaceJoined }) => {
  const [input, setInput] = useState(initialToken ?? "");
  const [preview, setPreview] = useState<InvitationPreview | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLookingUp, setIsLookingUp] = useState(false);
  const [isAccepting, setIsAccepting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const lookup = async (candidate: string) => {
    setIsLookingUp(true);
    setError(null);
    setPreview(null);
    try {
      const result = await api.lookupInvitation(candidate);
      setPreview(result);
      setToken(candidate);
    } catch (err) {
      setError(errorMessage(err, "This invitation could not be found."));
      setToken(null);
    } finally {
      setIsLookingUp(false);
    }
  };

  useEffect(() => {
    if (initialToken) {
      void lookup(initialToken);
    }
    // Runs once on mount only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleLookup = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const candidate = extractInvitationToken(input);
    if (!candidate) {
      setError("Paste the full invitation link or its 64-character token.");
      return;
    }
    void lookup(candidate);
  };

  const handleAccept = async () => {
    if (!token || isAccepting) return;
    setIsAccepting(true);
    setError(null);
    try {
      const accepted = await api.acceptInvitation(token);
      onWorkspaceJoined({ ...accepted.workspace, membership: accepted.membership });
    } catch (err) {
      setError(errorMessage(err, "Failed to accept the invitation."));
    } finally {
      setIsAccepting(false);
    }
  };

  return (
    <div>
      <form onSubmit={handleLookup}>
        <label htmlFor="invitation-token" className={FIELD_LABEL}>
          Join with an invitation
        </label>
        <div className="flex gap-2">
          <input
            id="invitation-token"
            type="text"
            value={input}
            onChange={(event) => {
              setInput(event.target.value);
              if (error) setError(null);
            }}
            placeholder="Paste the link"
            autoComplete="off"
            spellCheck={false}
            disabled={isLookingUp || isAccepting}
            className="field"
          />
          <button
            type="submit"
            disabled={isLookingUp || isAccepting || !input.trim()}
            className={`${BUTTON_SECONDARY} md:h-auto`}
          >
            {isLookingUp ? "Checking…" : "Check"}
          </button>
        </div>
      </form>

      {error && (
        <p role="alert" className={`${ALERT} mt-3`}>
          {error}
        </p>
      )}

      {preview && (
        <div role="status" className="mt-4 border-l-2 border-accent pl-4">
          <p className="font-display text-lg">{preview.workspace.name}</p>
          <p className="text-ink-secondary">
            {roleLabel(preview.role)}, invited as {preview.email}
          </p>
          <button
            type="button"
            onClick={() => void handleAccept()}
            disabled={isAccepting}
            className={`${BUTTON_PRIMARY} mt-3`}
          >
            {isAccepting ? "Joining…" : "Join workspace"}
          </button>
        </div>
      )}
    </div>
  );
};

export const WorkspaceGate: React.FC<WorkspaceGateProps> = ({
  workspaces,
  initialInvitationToken = null,
  onSelectWorkspace,
  onWorkspaceCreated,
  onWorkspaceJoined,
  onLogout,
  onHome,
}) => {
  const isEmpty = workspaces.length === 0;

  return (
    <Gate
      title={isEmpty ? "Make a workspace" : "Your workspaces"}
      intro={
        isEmpty
          ? "A workspace holds your projects and the people who work on them."
          : undefined
      }
      onHome={onHome}
    >
      <div className="space-y-8">
        {!isEmpty && (
          <OpenList
            label="Workspaces"
            items={workspaces}
            noteOf={(workspace) => roleLabel(workspace.membership?.role)}
            onOpen={onSelectWorkspace}
          />
        )}
        <NameForm
          label={isEmpty ? "Workspace name" : "New workspace"}
          placeholder="Acme Engineering"
          submitLabel="Create"
          autoFocus={isEmpty && !initialInvitationToken}
          onSubmit={async (name) => onWorkspaceCreated(await api.createWorkspace(name))}
        />
        <JoinByInvitation
          initialToken={initialInvitationToken}
          onWorkspaceJoined={onWorkspaceJoined}
        />
        <button
          type="button"
          onClick={() => void onLogout()}
          className={`${BUTTON_QUIET} -ml-2.5`}
        >
          Log out
        </button>
      </div>
    </Gate>
  );
};
