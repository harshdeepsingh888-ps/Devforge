/* Reading a list the server gives in pages, as a whole. No React. */

/** The most the server gives at once. */
export const PAGE_SIZE = 100;

/**
 * Asks for page after page until one is not full. An item added meanwhile moves
 * the others down a place, so one of them can come twice; it is kept once.
 */
export async function loadAllPages<T extends { id: string }>(
  loadPage: (page: number) => Promise<T[]>,
): Promise<T[]> {
  const found = new Map<string, T>();

  for (let page = 1; ; page += 1) {
    const items = await loadPage(page);
    for (const item of items) found.set(item.id, item);
    if (items.length < PAGE_SIZE) return [...found.values()];
  }
}
