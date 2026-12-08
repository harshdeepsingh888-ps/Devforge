import React from "react";

import { avatarTone, initialsOf } from "../../services/people";

interface AvatarProps {
  /** The person's display name. Shown as initials, and as the tooltip. */
  name: string | null | undefined;
  /** What the colour is derived from. Defaults to the name. */
  tone?: string;
  size?: "sm" | "md" | "lg";
  className?: string;
}

const SIZES = {
  sm: "h-6 w-6 text-[11px]",
  md: "h-8 w-8 text-xs",
  lg: "h-10 w-10 text-sm",
} as const;

/** A person's initials on a stable colour. Decorative text is hidden from screen readers; the name is the label. */
export const Avatar: React.FC<AvatarProps> = ({
  name,
  tone,
  size = "sm",
  className = "",
}) => (
  <span
    role="img"
    aria-label={name || "Unknown member"}
    title={name || "Unknown member"}
    className={`inline-grid shrink-0 select-none place-items-center rounded-full font-semibold leading-none text-white ring-2 ring-card ${SIZES[size]} ${avatarTone(
      tone || name || "?",
    )} ${className}`}
  >
    <span aria-hidden="true">{initialsOf(name)}</span>
  </span>
);
