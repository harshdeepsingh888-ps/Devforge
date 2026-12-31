import React, { createContext, useContext, useEffect, useRef } from "react";

import type { WorkItem } from "../types/api.types";

/** Answers whether the new item can now be seen on this screen. */
export type CreatedListener = (item: WorkItem) => boolean;

interface NewItemForm {
  /** Opens the form, for a child of `parent` when there is one. */
  open: (parent?: WorkItem) => void;
  subscribe: (listener: CreatedListener) => () => void;
}

const NewItemContext = createContext<NewItemForm>({
  open: () => undefined,
  subscribe: () => () => undefined,
});

export const NewItemProvider = NewItemContext.Provider;

export const useNewItemForm = (): NewItemForm["open"] => useContext(NewItemContext).open;

/** For a screen that shows items: calls back when one was created while it is open. */
export function useCreatedItems(listener: CreatedListener): void {
  const { subscribe } = useContext(NewItemContext);
  const listenerRef = useRef(listener);
  useEffect(() => {
    listenerRef.current = listener;
  });
  useEffect(() => subscribe((item) => listenerRef.current(item)), [subscribe]);
}
