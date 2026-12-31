import React, { useState } from "react";

/** Copies a text. Some browsers refuse; then show `CopyFallback`. */
export function useCopy(text: string) {
  const [copied, setCopied] = useState<"yes" | "failed" | null>(null);
  const copy = async (): Promise<void> => {
    try {
      // Not there at all without HTTPS.
      await navigator.clipboard.writeText(text);
      setCopied("yes");
    } catch {
      setCopied("failed");
    }
  };
  return { copied, copy: () => void copy(), forget: () => setCopied(null) };
}

export const CopyFallback: React.FC<{ label: string; text: string }> = ({ label, text }) => (
  <div role="alert" className="mt-2">
    <p className="text-[13px] text-danger">
      The browser did not allow copying. Select the text and copy it yourself.
    </p>
    <textarea
      readOnly
      aria-label={label}
      value={text}
      rows={Math.min(text.split("\n").length, 8)}
      onFocus={(event) => event.target.select()}
      className="field mt-2 w-full"
    />
  </div>
);
