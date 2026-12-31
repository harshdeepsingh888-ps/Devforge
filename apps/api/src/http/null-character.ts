/**
 * PostgreSQL cannot store the null character, and nobody types one. Found before a
 * query fails on it. Goes through the values without recursion: how deep they are
 * nested is up to the sender.
 */
export function hasNullCharacter(...values: unknown[]): boolean {
  const left = values;
  while (left.length > 0) {
    const value = left.pop();
    if (typeof value === "string") {
      if (value.includes("\0")) return true;
    } else if (typeof value === "object" && value !== null && !Buffer.isBuffer(value)) {
      for (const inner of Object.values(value)) left.push(inner);
    }
  }
  return false;
}
