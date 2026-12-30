import { useCallback, useEffect, useRef, useState } from "react";

import { loadDraft, storeDraft } from "../services/draft-storage";
import {
  afterSave,
  followStored,
  isEdited,
  isOutdated,
  readEditedText,
  type EditedText,
  type StoredText,
} from "../services/edited-text";

interface Options {
  stored: StoredText;
  /** Where a text that could not be saved is kept until the item is opened again. */
  draftKey: string;
  /** What is sent for a text, or null to go back to the stored one. */
  clean: (text: string) => string | null;
  /** Saves it. Answers with the text as stored, or null when it was not saved. */
  save: (text: string, base: StoredText) => Promise<StoredText | null>;
}

/** A field that saves itself, but never over a text its writer has not seen. */
export function useEditedText({ stored, draftKey, clean, save }: Options) {
  const [edited, setEdited] = useState<EditedText>(
    () => readEditedText(loadDraft(draftKey)) ?? { text: stored.text, base: stored },
  );
  const [wasKept] = useState(() => isEdited(edited));

  const followed = followStored(edited, stored);
  if (followed !== edited) setEdited(followed);

  // What a save that is still running, or the end of the page, needs to know.
  const latest = useRef({ edited: followed, stored, clean, save });
  latest.current = { edited: followed, stored, clean, save };
  const isMounted = useRef(true);
  const isTouched = useRef(false);
  const running = useRef<Promise<void>>(Promise.resolve());

  // Kept while it is written, so that a reload does not lose it either.
  useEffect(() => {
    storeDraft(draftKey, isEdited(followed) ? JSON.stringify(followed) : null);
  }, [draftKey, followed]);

  const set = useCallback((next: EditedText): void => {
    latest.current.edited = next;
    setEdited(next);
  }, []);

  const run = useCallback(
    async (base?: StoredText): Promise<void> => {
      const { edited: now, clean: cleaned, save: send } = latest.current;
      const from = base ?? now.base;
      if (!isEdited(now)) return;

      const text = cleaned(now.text);
      if (text === null || text === from.text) {
        set({ text: from.text, base: from });
        return;
      }
      const saved = await send(text, from);
      if (!saved) return;

      set(afterSave(latest.current.edited, now.text, saved));
      if (!isMounted.current) storeDraft(draftKey, null);
    },
    [draftKey, set],
  );

  /** One after the other, so that a save never collides with the one before it. */
  const queue = useCallback(
    (base?: StoredText): Promise<void> => (running.current = running.current.then(() => run(base))),
    [run],
  );

  const saveIfCurrent = useCallback((): void => {
    if (!isOutdated(latest.current.edited, latest.current.stored)) void queue();
  }, [queue]);

  // Escape and links close the item without the field being left first.
  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
      if (isTouched.current) saveIfCurrent();
    };
  }, [saveIfCurrent]);

  return {
    text: followed.text,
    /** Someone else's newer text, while it stands in the way of saving this one. */
    newer: isOutdated(followed, stored) ? stored.text : null,
    /** The text was left here unsaved earlier. */
    isLeftover: wasKept && isEdited(followed),
    change: (text: string) => {
      isTouched.current = true;
      set({ ...latest.current.edited, text });
    },
    /** For when the field is left. Waits for a choice when there is a newer text. */
    saveIfCurrent,
    saveAnyway: () => void queue(latest.current.stored),
    discard: () => set({ text: latest.current.stored.text, base: latest.current.stored }),
  };
}
