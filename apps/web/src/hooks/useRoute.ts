import { useCallback, useEffect, useMemo, useState } from "react";

import { buildPath, parseRoute, type AppRoute } from "../services/routes";

export interface NavigateOptions {
  /** Replace the current history entry instead of adding one (redirects, corrections). */
  replace?: boolean;
  /**
   * State to store on the new entry. A push without it stores none. A replace
   * without it keeps the state the entry already had, so correcting an
   * address does not erase what the app recorded about how it was reached.
   */
  state?: unknown;
  /** What follows the path in the address: "?view=list", or "#comment-1". */
  suffix?: string;
}

/**
 * The current route, kept in step with the address bar and the back and
 * forward buttons. Navigating writes the address with the History API; it
 * never reloads the page.
 *
 * The query string is not part of a route. A navigation drops it unless it
 * brings its own, which is what the invite flow wants: its token is stripped
 * from the address bar and must not come back.
 */
export function useRoute(): {
  route: AppRoute;
  navigate: (to: AppRoute, options?: NavigateOptions) => void;
} {
  const [pathname, setPathname] = useState<string>(() => window.location.pathname);

  useEffect(() => {
    const handlePopState = (): void => {
      setPathname(window.location.pathname);
    };

    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  const route = useMemo(() => parseRoute(pathname), [pathname]);

  const navigate = useCallback(
    (to: AppRoute, options: NavigateOptions = {}): void => {
      const target = buildPath(to);

      // Going where we already are would add a history entry that does
      // nothing, and the back button would appear to be broken.
      if (target !== window.location.pathname) {
        const state =
          options.state !== undefined
            ? options.state
            : options.replace
              ? window.history.state
              : null;

        window.history[options.replace ? "replaceState" : "pushState"](
          state,
          "",
          target + (options.suffix ?? ""),
        );
      }

      setPathname(target);
    },
    [],
  );

  return { route, navigate };
}
