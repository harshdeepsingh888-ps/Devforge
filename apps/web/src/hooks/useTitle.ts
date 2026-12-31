import { useEffect } from "react";

const NAME = "DevForge";
let usual: string | null = null;

/** Names the browser tab, so that several of them can be told apart. */
export function useTitle(title: string | null): void {
  useEffect(() => {
    if (!title) return;
    usual ??= document.title;
    document.title = `${title} · ${NAME}`;
    return () => {
      document.title = usual!;
    };
  }, [title]);
}
