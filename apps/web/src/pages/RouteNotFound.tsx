import React from "react";

import type { NotFoundReason } from "../services/route-resolution";

interface RouteNotFoundProps {
  reason: NotFoundReason;
  onGoHome: () => void;
}

/*
 * One message for a missing workspace, a missing project and a workspace
 * or project the user may not open. Telling them apart would let anyone
 * probe which ids exist, so the wording deliberately does not.
 */
const MESSAGES: Record<NotFoundReason, string> = {
  address: "This page does not exist.",
  workspace: "That workspace was not found, or you do not have access to it.",
  project: "That project was not found, or you do not have access to it.",
};

export const RouteNotFound: React.FC<RouteNotFoundProps> = ({
  reason,
  onGoHome,
}) => (
  <div className="flex h-screen w-screen items-center justify-center bg-page p-4 font-sans text-xs select-none">
    <div className="w-full max-w-md space-y-4 rounded-2xl border border-line bg-surface p-6 shadow-sm">
      <div className="font-bold text-sm font-mono uppercase tracking-wider text-ink">
        Not found
      </div>

      <div className="text-ink-muted">{MESSAGES[reason]}</div>

      <button
        type="button"
        onClick={onGoHome}
        className="rounded-full bg-accent px-5 py-2 font-semibold text-accent-fg transition hover:bg-accent-hover shadow-xs"
      >
        Go to your workspaces
      </button>
    </div>
  </div>
);
