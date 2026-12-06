import { useCallback, useEffect, useMemo, useState } from "react";

import { buildPath, parseRoute, type AppRoute } from "../services/routes";

export interface NavigateOptions {
  /** Replace the current history entry instead of adding one (redirects, corrections). */
  replace?: boolean;
}

/**
 * The current route, kept in step with the address bar and the back and
 * forward buttons. Navigating writes the address with the History API; it
 * never reloads the page.
 *
 * The query string is not part of a route. A navigation drops it, which is
 * what the invite flow wants: its token is stripped from the address bar
 * and must not come back.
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
        window.history[options.replace ? "replaceState" : "pushState"](
          null,
          "",
          target,
        );
      }

      setPathname(target);
    },
    [],
  );

  return { route, navigate };
}
