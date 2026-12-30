import React from "react";

import { useOpenAccountSettings } from "../../context/AccountSettingsContext";
import { fillRequest } from "../../services/account";
import { CopyField } from "../ui/CopyField";
import { BUTTON_SECONDARY } from "../ui/controls";

/** For an empty project: its code often exists already, and Claude can read it. */
export const FillFromRepository: React.FC<{ projectName: string }> = ({ projectName }) => {
  const openAccountSettings = useOpenAccountSettings();
  return (
    <section className="mt-8 border-t border-line pt-6">
      <h3 className="font-semibold text-ink">Is there code already?</h3>
      <p className="mb-4 mt-1.5 text-ink-secondary">
        Claude Code can read the repository and add what is built and what is left. It is told to
        show you the list first and to wait for your yes.
      </p>
      <ol className="space-y-5">
        <li>
          <p className="font-medium text-ink">1. Connect Claude Code to DevForge</p>
          <p className="mb-2.5 mt-1 text-ink-secondary">
            Once for this workspace. Without it, Claude can read the code but cannot reach this
            project.
          </p>
          <button type="button" onClick={openAccountSettings} className={BUTTON_SECONDARY}>
            Connect Claude
          </button>
        </li>
        <li>
          <p className="mb-2.5 font-medium text-ink">
            2. Start Claude Code in the repository's folder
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
};
