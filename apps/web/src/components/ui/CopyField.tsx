import React, { useId, useState } from "react";

import { BUTTON_SECONDARY, FIELD_LABEL } from "./controls";

/** Something to paste elsewhere. A secret stays hidden until asked for. */
export const CopyField: React.FC<{
  label: string;
  value: string;
  isSecret?: boolean;
  hint?: string;
}> = ({ label, value, isSecret = false, hint }) => {
  const id = useId();
  const [isShown, setIsShown] = useState(!isSecret);
  const [copied, setCopied] = useState<"yes" | "failed" | null>(null);

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied("yes");
    } catch {
      // Then it has to be selected by hand, so it must be readable.
      setIsShown(true);
      setCopied("failed");
    }
  };

  return (
    <div>
      <label htmlFor={id} className={FIELD_LABEL}>
        {label}
      </label>
      <div className="flex gap-2">
        <input
          id={id}
          // Not type="password": browsers would offer to save it.
          type="text"
          readOnly
          autoComplete="off"
          value={isShown ? value : "•".repeat(24)}
          onFocus={(event) => event.target.select()}
          className="field min-w-0 flex-1"
        />
        {isSecret && (
          <button
            type="button"
            onClick={() => setIsShown((shown) => !shown)}
            aria-label={isShown ? `Hide ${label}` : `Show ${label}`}
            className={BUTTON_SECONDARY}
          >
            {isShown ? "Hide" : "Show"}
          </button>
        )}
        <button
          type="button"
          onClick={() => void copy()}
          aria-label={`Copy ${label}`}
          className={BUTTON_SECONDARY}
        >
          {copied === "yes" ? "Copied" : "Copy"}
        </button>
      </div>
      <p role="status" className="sr-only">
        {copied === "yes" ? `${label} copied` : ""}
      </p>
      {copied === "failed" ? (
        <p role="alert" className="mt-1.5 text-[13px] text-danger">
          The browser did not allow copying. Select the text and copy it yourself.
        </p>
      ) : (
        hint && <p className="mt-1.5 text-[13px] text-ink-muted">{hint}</p>
      )}
    </div>
  );
};
