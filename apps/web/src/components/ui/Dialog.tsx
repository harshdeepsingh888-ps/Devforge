import React, { useId, useLayoutEffect, useRef } from "react";
import { X } from "lucide-react";

import { BUTTON_ICON } from "./controls";

interface DialogProps {
  title: string;
  /** Called for Escape, the close button and a click outside. */
  onClose: () => void;
  /** While something is being saved the dialog stays open. */
  locked?: boolean;
  /** "sheet" stands at the right edge at full height. */
  shape?: "dialog" | "sheet";
  children: React.ReactNode;
}

/**
 * The browser's own modal dialog: it keeps the keyboard inside, puts it back
 * where it was afterwards, and lies above everything else.
 */
export const Dialog: React.FC<DialogProps> = ({
  title,
  onClose,
  locked = false,
  shape = "dialog",
  children,
}) => {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  // A layout effect, because its end runs while the dialog is still in the page.
  // Only then can closing it put the keyboard back where it was.
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    // Opening focuses the first control, which is the close button. React's
    // autoFocus cannot help: it runs while the dialog is still hidden.
    dialog?.querySelector<HTMLElement>("[data-first-field]")?.focus();
    return () => dialog?.close();
  }, []);

  const requestClose = (): void => {
    if (!locked) onClose();
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => {
        // Of a dialog inside this one, which closes alone.
        if (event.target !== event.currentTarget) return;
        // The parent decides, by no longer rendering this.
        event.preventDefault();
        requestClose();
      }}
      onMouseDown={(event) => {
        // Only the backdrop: a press that starts inside and ends outside, as
        // when selecting text, must not close it.
        if (event.target === event.currentTarget) requestClose();
      }}
      className={
        shape === "sheet"
          ? "m-0 ml-auto h-dvh max-h-none w-full max-w-none animate-[sheet-in_180ms_ease-out] border-l border-line bg-page p-0 text-ink sm:w-[440px]"
          : "m-auto max-h-[calc(100dvh-32px)] w-[calc(100vw-32px)] max-w-lg animate-[dialog-in_160ms_ease-out] rounded-lg border border-line bg-page p-0 text-ink"
      }
    >
      <div className="flex max-h-[inherit] flex-col">
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 bg-page px-5 pb-3 pt-4">
          <h2 id={titleId} className="min-w-0 font-display text-lg">
            {title}
          </h2>
          <button
            type="button"
            onClick={requestClose}
            aria-label="Close"
            className={`${BUTTON_ICON} -mr-2`}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div className="px-5 pb-5">{children}</div>
      </div>
    </dialog>
  );
};
