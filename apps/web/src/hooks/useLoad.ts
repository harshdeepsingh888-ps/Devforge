import { useCallback, useEffect, useRef, useState } from "react";

interface Loaded<T> {
  /** Null until the first answer for this key. */
  data: T | null;
  error: unknown;
  /** Asks again; what is on screen stays until the answer comes. */
  reload: () => void;
  setData: (data: T) => void;
}

/** Loads something for a screen, again whenever `key` changes. */
export function useLoad<T>(key: string, load: () => Promise<T>): Loaded<T> {
  const [state, setState] = useState<{ key: string; data: T | null; error: unknown }>({
    key,
    data: null,
    error: null,
  });
  const [attempt, setAttempt] = useState(0);
  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    let isCurrent = true;

    loadRef.current().then(
      (data) => isCurrent && setState({ key, data, error: null }),
      (error: unknown) => isCurrent && setState({ key, data: null, error }),
    );

    return () => {
      isCurrent = false;
    };
  }, [key, attempt]);

  const isFor = state.key === key;
  return {
    data: isFor ? state.data : null,
    error: isFor ? state.error : null,
    reload: useCallback(() => setAttempt((current) => current + 1), []),
    setData: useCallback((data: T) => setState({ key, data, error: null }), [key]),
  };
}
