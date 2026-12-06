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
  <div className="flex h-screen w-screen items-center justify-center bg-[#ffffff] p-4 font-sans text-xs select-none">
    <div className="w-full max-w-md space-y-4 rounded-2xl border border-[#d5d9e2] bg-[#f9f8f6] p-6 shadow-sm">
      <div className="font-bold text-sm font-mono uppercase tracking-wider text-[#0a0a0a]">
        Not found
      </div>

      <div className="text-[#858585]">{MESSAGES[reason]}</div>

      <button
        type="button"
        onClick={onGoHome}
        className="rounded-full bg-[#0a0a0a] px-5 py-2 font-semibold text-white transition hover:bg-[#262626] shadow-xs"
      >
        Go to your workspaces
      </button>
    </div>
  </div>
);
