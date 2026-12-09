import React, { useId } from "react";

/**
 * The glyph on its own: a solid D with a hammer cut out of it (the forge).
 * It takes its colour from the text colour around it; the hammer is a hole,
 * so whatever is behind shows through. Keep the paths in step with
 * public/favicon.svg.
 */
export const BrandMark: React.FC<{ className?: string }> = ({
  className = "",
}) => {
  const maskId = useId();
  return (
    <svg
      viewBox="0 0 32 32"
      className={className}
      fill="currentColor"
      aria-hidden="true"
    >
      <mask id={maskId}>
        <rect width="32" height="32" fill="#fff" />
        <g fill="#000" stroke="#000">
          <path d="M11 24 L19 16" strokeWidth="3.4" strokeLinecap="round" />
          <rect
            x="14.5"
            y="11"
            width="12"
            height="6.4"
            rx="1.4"
            stroke="none"
            transform="rotate(45 20.5 14.5)"
          />
        </g>
      </mask>
      <path
        d="M7 4 H15.5 C22.5 4 27 9.5 27 16 C27 22.5 22.5 28 15.5 28 H7 Z"
        mask={`url(#${maskId})`}
      />
    </svg>
  );
};

/**
 * The DevForge mark: the glyph, then the wordmark. One place so the sidebar
 * and the sign-in pages cannot drift apart.
 */
export const Brand: React.FC<{ className?: string }> = ({ className = "" }) => (
  <span
    className={`inline-flex items-center gap-2 font-display text-ink ${className}`}
  >
    <BrandMark className="h-[1.2em] w-[1.2em] shrink-0 text-accent" />
    <span className="leading-none">DevForge</span>
  </span>
);
