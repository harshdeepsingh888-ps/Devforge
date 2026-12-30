import type { AuthUser } from "../auth/auth.types.js";

export interface PasswordChange {
  userId: string;
  /** The hash the old password was checked against. */
  currentPasswordHash: string;
  newPasswordHash: string;
  /** The session that asks. It stays signed in; every other one ends. */
  sessionId: string;
}

/** What stopped working because of a new password. */
export interface EndedAccess {
  endedSessions: number;
  deletedKeys: number;
  endedConnections: number;
}

export interface AccountRepository {
  findById(userId: string): Promise<AuthUser | null>;
  rename(userId: string, displayName: string): Promise<AuthUser | null>;
  /**
   * Stores the new password, ends the other sessions and deletes the person's
   * access keys and connected assistants: all of it or nothing.
   * Returns how many it ended, or null when nothing was changed: the asking
   * session is over, or the password was changed by someone else meanwhile.
   */
  changePassword(change: PasswordChange): Promise<EndedAccess | null>;
}
