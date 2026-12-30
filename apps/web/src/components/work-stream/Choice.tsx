import React from "react";
import { ChevronDown } from "lucide-react";

import { openOnArrow } from "../ui/open-on-arrow";

/** The browser's own select, dressed as text until it is pointed at. */
export const Choice: React.FC<{
  label: string;
  value: string;
  disabled: boolean;
  className?: string;
  onChange: (value: string) => void;
  children: React.ReactNode;
}> = ({ label, value, disabled, className = "", onChange, children }) => (
  <span className={`group/choice relative block min-w-0 flex-1 ${className}`}>
    <select
      aria-label={label}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={openOnArrow}
      className="field-quiet h-10 w-full appearance-none truncate pl-2 pr-7 md:h-8 [&>option]:bg-card [&>option]:text-ink"
    >
      {children}
    </select>
    {!disabled && (
      <ChevronDown
        className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted"
        aria-hidden="true"
      />
    )}
  </span>
);
