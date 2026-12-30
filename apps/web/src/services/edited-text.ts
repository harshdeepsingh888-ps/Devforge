/* A text someone may be editing while another person changes it. No React. */

/** A text as the server has it, with what stands for exactly this text. */
export interface StoredText {
  text: string;
  version: string;
}

export interface EditedText {
  /** What is in the field. */
  text: string;
  /** The stored text the writing began from. */
  base: StoredText;
}

export const isEdited = ({ text, base }: EditedText): boolean => text !== base.text;

/**
 * Follows the stored text while nobody has typed. Once someone has, their text
 * stays, still based on what they had in front of them.
 */
export function followStored(edited: EditedText, stored: StoredText): EditedText {
  const isKnown = stored.version === edited.base.version && stored.text === edited.base.text;
  if (isKnown || (isEdited(edited) && edited.text !== stored.text)) return edited;
  return { text: stored.text, base: stored };
}

/** The stored text is newer than the one the writer saw, so saving needs a choice. */
export const isOutdated = (edited: EditedText, stored: StoredText): boolean =>
  isEdited(edited) && edited.base.version !== stored.version;

/** After a save: what was typed while it ran is kept, based on what was saved. */
export const afterSave = (
  edited: EditedText,
  sent: string,
  saved: StoredText,
): EditedText => ({ text: edited.text === sent ? saved.text : edited.text, base: saved });

/** An unfinished text kept for later, or null when it cannot be used. */
export function readEditedText(kept: string | null): EditedText | null {
  if (!kept) return null;
  try {
    const { text, base } = JSON.parse(kept) as Partial<EditedText>;
    return typeof text === "string" &&
      typeof base?.text === "string" &&
      typeof base.version === "string"
      ? { text, base: { text: base.text, version: base.version } }
      : null;
  } catch {
    return null;
  }
}
