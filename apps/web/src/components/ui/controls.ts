/* The button shapes, in one place so every screen uses the same three. */

const BASE =
  "inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-45";
const SIZE = "h-10 px-4 md:h-9 md:px-3.5";

/** The one thing to press on a screen. */
export const BUTTON_PRIMARY = `${BASE} ${SIZE} bg-accent text-accent-fg enabled:hover:bg-accent-hover`;
export const BUTTON_SECONDARY = `${BASE} ${SIZE} border border-line bg-card text-ink enabled:hover:border-line-strong enabled:hover:bg-hover`;
export const BUTTON_DANGER = `${BASE} ${SIZE} border border-danger/50 text-danger enabled:hover:bg-danger/10`;
export const BUTTON_QUIET = `${BASE} h-10 px-2.5 font-medium text-ink-secondary enabled:hover:bg-hover enabled:hover:text-ink md:h-8`;
export const BUTTON_ICON =
  "inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-hover hover:text-ink disabled:opacity-45 md:h-8 md:w-8";

export const FIELD_LABEL = "mb-1.5 block text-[13px] font-medium text-ink-secondary";

export const ALERT =
  "rounded-md border border-danger/40 bg-danger/10 px-3 py-2.5 text-sm text-danger";
