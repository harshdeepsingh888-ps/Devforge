import React from "react";

/**
 * The glyph on its own: a thread running through three nodes. It takes its
 * colour from the text colour around it.
 */
export const BrandMark: React.FC<{ className?: string }> = ({
  className = "",
}) => (
  <svg
    viewBox="0 0 26 26"
    className={className}
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    aria-hidden="true"
  >
    <path d="M2 20 C 8 20, 8 6, 13 6 S 18 20, 24 20" strokeLinecap="round" />
    <circle cx="2.5" cy="20" r="2" fill="currentColor" stroke="none" />
    <circle cx="13" cy="6" r="2" fill="currentColor" stroke="none" />
    <circle cx="23.5" cy="20" r="2" fill="currentColor" stroke="none" />
  </svg>
);

/**
 * The DevForge mark: the glyph, then the wordmark. One place so the sidebar
 * and the sign-in pages cannot drift apart.
 */
export const Brand: React.FC<{ className?: string }> = ({ className = "" }) => (
  <span
    className={`inline-flex items-center gap-2 font-display text-ink ${className}`}
  >
    <BrandMark className="h-[1.05em] w-[1.05em] shrink-0 text-accent" />
    <span className="leading-none">DevForge</span>
  </span>
);
