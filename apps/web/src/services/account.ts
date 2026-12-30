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
export const passwordChangedMessage = (endedSessions: number): string =>
  endedSessions === 0
    ? "Your password is changed."
    : "Your password is changed. Everywhere else you were signed in is signed out within 15 minutes.";
