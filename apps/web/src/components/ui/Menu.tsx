import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { Check, type LucideIcon } from "lucide-react";

const CloseMenu = createContext<() => void>(() => undefined);

interface MenuProps {
  /** The accessible name of the button, when its content does not say it. */
  label?: string;
  /** What the button shows. */
  trigger: React.ReactNode;
  className?: string;
  align?: "start" | "end";
  children: React.ReactNode;
}

const GAP = 4;

/**
 * A button with a menu under it. The menu is drawn at the end of the page, so
 * a scrolling column or panel cannot cut it off.
 */
export const Menu: React.FC<MenuProps> = ({
  label,
  trigger,
  className,
  align = "start",
  children,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const close = useCallback((): void => {
    setIsOpen(false);
    buttonRef.current?.focus();
  }, []);

  useLayoutEffect(() => {
    const menu = menuRef.current;
    const button = buttonRef.current;
    if (!isOpen || !menu || !button) return;

    const anchor = button.getBoundingClientRect();
    const { width, height } = menu.getBoundingClientRect();
    const below = anchor.bottom + GAP;
    const fitsBelow = below + height <= window.innerHeight - GAP;
    const left = align === "end" ? anchor.right - width : anchor.left;

    menu.style.top = `${Math.max(GAP, fitsBelow ? below : anchor.top - height - GAP)}px`;
    menu.style.left = `${Math.min(Math.max(GAP, left), window.innerWidth - width - GAP)}px`;
    menu.querySelector<HTMLElement>("[role^=menuitem]")?.focus();
  }, [isOpen, align]);

  useEffect(() => {
    if (!isOpen) return;

    const isInside = (event: Event): boolean =>
      event.target instanceof Node &&
      Boolean(
        menuRef.current?.contains(event.target) ||
          buttonRef.current?.contains(event.target),
      );
    const closeOutside = (event: Event): void => {
      if (!isInside(event)) setIsOpen(false);
    };
    const closeOnResize = (): void => setIsOpen(false);

    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("scroll", closeOutside, true);
    window.addEventListener("resize", closeOnResize);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("scroll", closeOutside, true);
      window.removeEventListener("resize", closeOnResize);
    };
  }, [isOpen]);

  const handleKeyDown = (event: React.KeyboardEvent): void => {
    const items = [
      ...(menuRef.current?.querySelectorAll<HTMLElement>("[role^=menuitem]") ?? []),
    ];
    const index = items.indexOf(document.activeElement as HTMLElement);
    const focus = (next: number): void => {
      event.preventDefault();
      items[(next + items.length) % items.length]?.focus();
    };

    switch (event.key) {
      case "Escape":
        // Only the menu closes, not the panel or page it is on.
        event.preventDefault();
        event.nativeEvent.stopImmediatePropagation();
        close();
        break;
      case "Tab":
        setIsOpen(false);
        break;
      case "ArrowDown":
        focus(index + 1);
        break;
      case "ArrowUp":
        focus(index - 1);
        break;
      case "Home":
        focus(0);
        break;
      case "End":
        focus(-1);
        break;
    }
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        onClick={() => setIsOpen((current) => !current)}
        className={className}
      >
        {trigger}
      </button>
      {isOpen &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            aria-label={label}
            onKeyDown={handleKeyDown}
            // React passes events up through the portal to whatever holds the
            // button, a card for one. Those presses were meant for the menu.
            onClick={(event) => event.stopPropagation()}
            className="fixed left-0 top-0 z-[60] max-h-[min(420px,80vh)] min-w-[200px] max-w-[300px] overflow-y-auto rounded-md border border-line-strong/60 bg-card p-1 text-sm text-ink shadow-[0_12px_32px_rgb(0_0_0/0.28)]"
          >
            <CloseMenu.Provider value={close}>{children}</CloseMenu.Provider>
          </div>,
          document.body,
        )}
    </>
  );
};

const ITEM =
  "flex min-h-10 w-full items-center gap-2.5 rounded px-2.5 py-1.5 text-left outline-none focus:bg-hover hover:bg-hover disabled:opacity-45 md:min-h-8";

export const MenuItem: React.FC<{
  icon?: LucideIcon;
  /** Something other than an icon in the icon's place. */
  mark?: React.ReactNode;
  tone?: "danger";
  disabled?: boolean;
  onSelect: () => void;
  children: React.ReactNode;
}> = ({ icon: Icon, mark, tone, disabled, onSelect, children }) => {
  const close = useContext(CloseMenu);
  return (
    <button
      type="button"
      role="menuitem"
      tabIndex={-1}
      disabled={disabled}
      onClick={() => {
        close();
        onSelect();
      }}
      className={`${ITEM} ${tone === "danger" ? "text-danger" : ""}`}
    >
      {Icon ? (
        <Icon
          className={`h-4 w-4 shrink-0 ${tone === "danger" ? "" : "text-ink-muted"}`}
          aria-hidden="true"
        />
      ) : (
        mark
      )}
      <span className="min-w-0 flex-1 truncate">{children}</span>
    </button>
  );
};

/** A choice that can be on or off. The menu stays open, to pick several. */
export const MenuCheck: React.FC<{
  checked: boolean;
  /** One of several, where picking this one clears the others. */
  exclusive?: boolean;
  onSelect: () => void;
  children: React.ReactNode;
}> = ({ checked, exclusive = false, onSelect, children }) => (
  <button
    type="button"
    role={exclusive ? "menuitemradio" : "menuitemcheckbox"}
    aria-checked={checked}
    tabIndex={-1}
    onClick={onSelect}
    className={ITEM}
  >
    <Check
      className={`h-4 w-4 shrink-0 text-accent ${checked ? "" : "opacity-0"}`}
      strokeWidth={2.5}
      aria-hidden="true"
    />
    <span className="min-w-0 flex-1 truncate">{children}</span>
  </button>
);

export const MenuHeading: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => (
  <div className="px-2.5 pb-1 pt-2 text-xs text-ink-muted">{children}</div>
);

export const MenuLine: React.FC = () => (
  <div role="separator" className="mx-2.5 my-1 border-t border-line" />
);
