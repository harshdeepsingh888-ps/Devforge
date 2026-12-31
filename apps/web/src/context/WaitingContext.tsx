import React, { createContext, useContext, useEffect, useMemo, useRef } from "react";

import { api } from "../api/api";
import { useLoad } from "../hooks/useLoad";
import { isDueSoon } from "../services/due-date";
import type { Waiting } from "../types/api.types";

interface WaitingState {
  /** Null while it loads, and when it could not be loaded. */
  waiting: Waiting | null;
  hasFailed: boolean;
  count: number;
  /** For a change made here that answers something. */
  reload: () => void;
}

const WaitingContext = createContext<WaitingState>({
  waiting: null,
  hasFailed: false,
  count: 0,
  reload: () => undefined,
});

/** What waits for the signed-in person. Asked for again on every other screen they open. */
export const WaitingProvider: React.FC<{
  workspaceId: string;
  /** Stands for the screen that is open. */
  screen: string;
  children: React.ReactNode;
}> = ({ workspaceId, screen, children }) => {
  const { data, error, reload } = useLoad(workspaceId, () => api.getWaiting(workspaceId), {
    isLive: true,
  });

  const shownScreen = useRef(screen);
  useEffect(() => {
    if (shownScreen.current === screen) return;
    shownScreen.current = screen;
    reload();
  }, [screen, reload]);

  const value = useMemo((): WaitingState => {
    const waiting = data && {
      ...data,
      dated: data.dated.filter(({ dueDate }) => dueDate !== null && isDueSoon(dueDate)),
    };
    return {
      waiting,
      hasFailed: error !== null,
      count: waiting
        ? waiting.questions.length +
          waiting.reviews.length +
          waiting.dated.length +
          waiting.decisions.length
        : 0,
      reload,
    };
  }, [data, error, reload]);

  return <WaitingContext.Provider value={value}>{children}</WaitingContext.Provider>;
};

export const useWaiting = (): WaitingState => useContext(WaitingContext);
