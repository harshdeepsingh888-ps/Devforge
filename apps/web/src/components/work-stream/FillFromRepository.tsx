import React from "react";

import { useOpenAccountSettings } from "../../context/AccountSettingsContext";
import { fillRequest } from "../../services/account";
import { CopyField } from "../ui/CopyField";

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
      <CopyField
        label="Say this to Claude Code in the repository's folder"
        value={fillRequest(projectName)}
        hint="Reload this page when it has finished."
      />
      <p className="mt-3 text-[13px] text-ink-secondary">
        It needs to be connected once.{" "}
        <button
          type="button"
          onClick={openAccountSettings}
          className="rounded text-ink underline underline-offset-2"
        >
          Connect Claude
        </button>
      </p>
    </section>
  );
};
