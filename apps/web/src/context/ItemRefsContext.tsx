import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

import { api } from "../api/api";
import type { ItemRef } from "../types/api.types";

interface ItemRefs {
  workspaceId: string;
  /** The items known so far, by key. */
  refs: ReadonlyMap<string, ItemRef>;
  /** Looks up the keys that are not known. Those of no item stay unknown. */
  ask: (keys: readonly string[]) => void;
}

const ItemRefsContext = createContext<ItemRefs | null>(null);

/** The server's limit for one question. */
const KEYS_AT_ONCE = 50;
/** A whole page of comments asks once. */
const COLLECT_MS = 50;
/** An item can be created after its key was written down. */
const ASK_AGAIN_MS = 60_000;

/** Which items the keys in a workspace's texts stand for. */
export const ItemRefsProvider: React.FC<{
  workspaceId: string;
  children: React.ReactNode;
}> = ({ workspaceId, children }) => {
  const [refs, setRefs] = useState<ReadonlyMap<string, ItemRef>>(new Map());
  const askedAt = useRef(new Map<string, number>());
  const waiting = useRef(new Set<string>());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      askedAt.current.clear();
      waiting.current.clear();
    },
    [workspaceId],
  );

  const ask = useCallback(
    (keys: readonly string[]): void => {
      const now = Date.now();
      for (const key of keys) {
        if (now - (askedAt.current.get(key) ?? -Infinity) < ASK_AGAIN_MS) continue;
        askedAt.current.set(key, now);
        waiting.current.add(key);
      }
      if (waiting.current.size === 0 || timer.current) return;

      timer.current = setTimeout(() => {
        timer.current = null;
        const wanted = [...waiting.current];
        waiting.current.clear();
        for (let start = 0; start < wanted.length; start += KEYS_AT_ONCE) {
          api.getItemRefs(workspaceId, wanted.slice(start, start + KEYS_AT_ONCE)).then(
            (found) => {
              if (found.length === 0) return;
              setRefs((known) => new Map([...known, ...found.map((ref) => [ref.key, ref] as const)]));
            },
            () => {
              // The text can be read without its links.
            },
          );
        }
      }, COLLECT_MS);
    },
    [workspaceId],
  );

  const value = useMemo(() => ({ workspaceId, refs, ask }), [workspaceId, refs, ask]);
  return <ItemRefsContext.Provider value={value}>{children}</ItemRefsContext.Provider>;
};

export function useItemRefs(): ItemRefs {
  const itemRefs = useContext(ItemRefsContext);
  if (!itemRefs) throw new Error("useItemRefs needs an ItemRefsProvider above it.");
  return itemRefs;
}
