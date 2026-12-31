import { useEffect, useState } from "react";

/** A glance at another window is no reason to load everything again. */
const AWAY_MS = 5_000;

/**
 * Counts how often somebody came back to this window. Meanwhile a colleague or an
 * assistant may have changed what is on screen, so screens load again when it goes up.
 */
export function useReturns(): number {
  const [returns, setReturns] = useState(0);

  useEffect(() => {
    let leftAt: number | null = null;
    const check = (): void => {
      if (document.visibilityState === "hidden" || !document.hasFocus()) {
        leftAt ??= Date.now();
        return;
      }
      if (leftAt !== null && Date.now() - leftAt >= AWAY_MS) setReturns((count) => count + 1);
      leftAt = null;
    };
    check();

    window.addEventListener("focus", check);
    window.addEventListener("blur", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.removeEventListener("focus", check);
      window.removeEventListener("blur", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);

  return returns;
}
