/* What to tell someone who fills in the password form. No React. */

export const MIN_PASSWORD_LENGTH = 8;

export interface PasswordForm {
  current: string;
  next: string;
  repeated: string;
}

/**
 * What is wrong with the form, or null when it can be sent. There is no way to
 * reset a forgotten password yet, so a typo in the new one would lock people out:
 * that is why it is asked for twice.
 */
export function passwordProblem({ current, next, repeated }: PasswordForm): string | null {
  if (next.length < MIN_PASSWORD_LENGTH) {
    return `The new password needs at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  if (next !== repeated) return "The two new passwords are not the same.";
  if (next === current) return "The new password is the same as the current one.";
  return null;
}

/** Said after the change. An ended session can still read for a few minutes. */
export const passwordChangedMessage = (
  endedSessions: number,
  /** Keys and connections: each let an assistant in. */
  disconnected: number,
): string =>
  [
    "Your password is changed.",
    endedSessions > 0 &&
      "Everywhere else you were signed in is signed out within 15 minutes.",
    disconnected > 0 && "Claude is disconnected; connect it again.",
  ]
    .filter(Boolean)
    .join(" ");

/** What to say to Claude in the folder of a project's code. */
export const fillRequest = (projectName: string): string =>
  `Look at this repository and fill the DevForge project "${projectName}" from it.`;

/**
 * Adds DevForge to Claude Code and opens the browser to sign in. The semicolon works
 * in PowerShell and in the terminals of a Mac or Linux.
 */
export const claudeSignInCommand = (origin: string): string =>
  `claude mcp add --scope user --transport http devforge ${origin}/mcp; claude mcp login devforge`;

/**
 * What to run once in a terminal. For every folder on the computer ("user"),
 * because one workspace holds the projects of several repositories.
 */
export const claudeCodeCommand = (origin: string, key: string): string =>
  `claude mcp add --scope user --transport http devforge ${origin}/mcp --header "Authorization: Bearer ${key}"`;
