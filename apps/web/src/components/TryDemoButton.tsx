import React, { useEffect, useRef, useState } from "react";

import { api, type DemoSession } from "../api/api";
import { demoErrorMessage } from "../services/demo";

interface TryDemoButtonProps {
  /** Called once the demo account is signed in and its board can be opened. */
  onStarted: (session: DemoSession) => void;
  /** The button's own look, so it can sit on the dark hero or the light page. */
  className: string;
  /** Colour of the message under the button; depends on the surface behind it. */
  tone?: "night" | "page";
  children?: React.ReactNode;
}

/** After this long the wait is more than a moment, so say why. */
const SLOW_AFTER_MS = 4_000;

/**
 * "Try the demo": one click makes a throwaway account with a filled-in
 * workspace and signs in. The first visit after a quiet spell can take a
 * minute while the free server wakes up, so the button shows a busy state and,
 * once it is clearly slow, says so rather than looking frozen.
 */
export const TryDemoButton: React.FC<TryDemoButtonProps> = ({
  onStarted,
  className,
  tone = "page",
  children = "Try the demo",
}) => {
  const [isStarting, setIsStarting] = useState(false);
  const [isSlow, setIsSlow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isMounted = useRef(true);

  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (!isStarting) {
      setIsSlow(false);
      return;
    }

    const timer = window.setTimeout(() => setIsSlow(true), SLOW_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [isStarting]);

  const handleClick = async (): Promise<void> => {
    if (isStarting) {
      return;
    }

    setIsStarting(true);
    setError(null);

    try {
      const session = await api.startDemo();
      onStarted(session);
    } catch (caught) {
      if (isMounted.current) {
        setError(demoErrorMessage(caught));
      }
    } finally {
      if (isMounted.current) {
        setIsStarting(false);
      }
    }
  };

  const noteColour =
    tone === "night" ? "text-[#C3C3CC]" : "text-ink-secondary";
  const errorColour = tone === "night" ? "text-[#FFB4A8]" : "text-rose-700";

  // A fragment on purpose: inside a wrapping row of buttons the message takes a
  // line of its own after all of them (order-last, full width), so showing it
  // never reshuffles the buttons.
  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        disabled={isStarting}
        aria-busy={isStarting}
        className={`${className} disabled:cursor-wait disabled:opacity-70`}
      >
        {isStarting ? "Setting up your demo…" : children}
      </button>

      {isSlow && !error && (
        <p
          role="status"
          className={`order-last w-full basis-full text-[13px] ${noteColour}`}
        >
          Still working. The free server may be waking up, which can take up to
          a minute the first time.
        </p>
      )}

      {error && (
        <p
          role="alert"
          className={`order-last w-full basis-full text-[13px] ${errorColour}`}
        >
          {error}
        </p>
      )}
    </>
  );
};
