import React from "react";

import { Gate } from "../components/Gate";
import { BUTTON_PRIMARY } from "../components/ui/controls";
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
  <Gate title="Not found" intro={MESSAGES[reason]}>
    <button type="button" onClick={onGoHome} className={BUTTON_PRIMARY}>
      Go to your workspaces
    </button>
  </Gate>
);
