import React, { createContext, useContext } from "react";

import { buildPath, type AppRoute } from "../services/routes";
import type { NavigateOptions } from "../hooks/useRoute";

export type Navigate = (to: AppRoute, options?: NavigateOptions) => void;

const NavigateContext = createContext<Navigate | null>(null);

export const NavigateProvider = NavigateContext.Provider;

export function useNavigate(): Navigate {
  const navigate = useContext(NavigateContext);
  if (!navigate) throw new Error("useNavigate needs a NavigateProvider above it.");
  return navigate;
}

/**
 * A real link to another screen. A plain click opens it without a page load;
 * any other click is left to the browser, so "open in a new tab" works.
 */
export const RouteLink: React.FC<{
  to: AppRoute;
  /** What follows the path in the address: "?view=list", or "#comment-1". */
  suffix?: string;
  className?: string;
  title?: string;
  /** It leads to where the person already is. */
  isCurrent?: boolean;
  children: React.ReactNode;
}> = ({ to, suffix = "", className, title, isCurrent = false, children }) => {
  const navigate = useNavigate();

  return (
    <a
      href={buildPath(to) + suffix}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        navigate(to, { suffix });
      }}
      aria-current={isCurrent ? "page" : undefined}
      className={className}
      title={title}
    >
      {children}
    </a>
  );
};
