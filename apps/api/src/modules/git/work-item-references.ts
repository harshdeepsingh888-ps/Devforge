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

/** Enough for what somebody wrote; the release notes a bot pastes go on for pages. */
const MAX_READ_LENGTH = 20_000;
const MAX_KEYS = 50;

/**
 * The items a pull request is about: named in its title, its branch
 * ("cr-42-keep-coupon") or its description. What a template says in a comment is
 * not something the author wrote.
 */
export function findPullRequestItemKeys({
  title,
  branch,
  body,
}: {
  title: string;
  branch: string;
  body: string;
}): string[] {
  const written = body.replace(/<!--[\s\S]*?(?:-->|$)/g, " ").slice(0, MAX_READ_LENGTH);
  return findWorkItemKeys([title, branch, written].join("\n")).slice(0, MAX_KEYS);
}

const CLOSING =
  /(?<![A-Za-z0-9-])(?:closes|closed|fixes|fixed|resolves|resolved):?[ \t]+((?:[A-Za-z][A-Za-z0-9]{1,9}-[1-9][0-9]{0,8}(?![A-Za-z0-9-])(?:[ \t]*(?:,|and|&)[ \t]*(?=[A-Za-z][A-Za-z0-9]{1,9}-[1-9]))?)+)/gi;

/**
 * The keys a commit message says are finished: "closes CR-42", "fixes CR-1 and
 * CR-2". The word has to stand right before the key. A plain "fix" is not enough,
 * because "fix CR-42 on Safari" is often only a part of it. A revert quotes the
 * message of what it undoes, so it finishes nothing.
 */
export function findClosedItemKeys(message: string): string[] {
  if (/^\s*revert\b/i.test(message)) return [];
  return [
    ...new Set([...message.matchAll(CLOSING)].flatMap(([, keys]) => findWorkItemKeys(keys!))),
  ];
}

const GENERATED_ID =
  /\b(?:c[a-z0-9]{24}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\b/g;

/** The generated ids (cuid or UUID) a commit message mentions, each once. */
export function findGeneratedIds(message: string): string[] {
  return [...new Set(message.match(GENERATED_ID) ?? [])];
}
