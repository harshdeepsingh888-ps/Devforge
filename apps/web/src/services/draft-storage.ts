/* Unfinished texts, kept in this tab so that leaving a page does not lose them. */

export const loadDraft = (key: string): string | null => {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
};

export const storeDraft = (key: string, value: string | null): void => {
  try {
    if (value === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, value);
  } catch {
    // Without storage a draft lives only as long as the page.
  }
};
