import React from "react";

import { RouteLink } from "../../context/NavigateContext";
import { fillRequest } from "../../services/account";
import { CopyField } from "../ui/CopyField";
import { BUTTON_SECONDARY } from "../ui/controls";

/** For an empty project: its code often exists already, and an assistant can read it. */
export const FillFromRepository: React.FC<{ workspaceId: string; projectName: string }> = ({
  workspaceId,
  projectName,
}) => (
  <section className="mt-8 border-t border-line pt-6">
    <h3 className="font-semibold text-ink">Is there code already?</h3>
    <p className="mb-4 mt-1.5 text-ink-secondary">
      An assistant such as Claude Code can read the repository and add what is built and what is
      left. It is told to show you the list first and to wait for your yes.
    </p>
    <ol className="space-y-5">
      <li>
        <p className="font-medium text-ink">1. Connect your assistant to DevForge</p>
        <p className="mb-2.5 mt-1 text-ink-secondary">
          Once for this workspace. Without it, the assistant can read the code but cannot reach
          this project.
        </p>
        <RouteLink to={{ kind: "claude", workspaceId }} className={BUTTON_SECONDARY}>
          Connect an assistant
        </RouteLink>
      </li>
      <li>
        <p className="mb-2.5 font-medium text-ink">
          2. Start the assistant in the repository's folder
        </p>
        <CopyField
          label="Then say this"
          value={fillRequest(projectName)}
          hint="Reload this page when it has finished."
        />
      </li>
    </ol>
  </section>
);
