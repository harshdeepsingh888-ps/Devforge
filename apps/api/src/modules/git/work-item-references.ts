// A project key (it starts with a letter), a dash and a number, standing on
// their own: "CR-42", "(chk-7)", "CR-42-fix-login", but not "XCR-42x" or
// "foo-cr-42". Numbers stop at nine digits, which always fit the database column.
const ITEM_KEY =
  /(?<![A-Za-z0-9-])([A-Za-z][A-Za-z0-9]{1,9})-([1-9][0-9]{0,8})(?![A-Za-z0-9])/g;

/**
 * The work item keys a commit message mentions, in capitals, each once. Some
 * will not be items ("UTF-8"), so they still have to be looked up.
 */
export function findWorkItemKeys(message: string): string[] {
  const keys = new Set<string>();
  for (const [, projectKey, number] of message.matchAll(ITEM_KEY)) {
    keys.add(`${projectKey!.toUpperCase()}-${number}`);
  }
  return [...keys];
}

const GENERATED_ID =
  /\b(?:c[a-z0-9]{24}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\b/g;

/** The generated ids (cuid or UUID) a commit message mentions, each once. */
export function findGeneratedIds(message: string): string[] {
  return [...new Set(message.match(GENERATED_ID) ?? [])];
}
