import type { InMemoryUserRepository } from "../auth/repositories/memory/in-memory-user.repository.js";

/**
 * Counting and cleaning up the throwaway demo accounts. Nothing here can touch
 * an account that was not created by the demo: every query is limited to users
 * that have `demoExpiresAt` set, which only the demo service sets.
 */
export interface DemoRepository {
  /** Demo accounts whose expiry is later than `moment`. */
  countUsersExpiringAfter(moment: Date): Promise<number>;

  /**
   * Deletes up to `limit` demo accounts whose expiry has passed, together with
   * the demo workspaces they were in (and everything inside those). A workspace
   * that also has a real, non-demo member is kept. Resolves how many demo
   * accounts were removed.
   */
  purgeExpired(now: Date, limit: number): Promise<number>;
}

/**
 * For tests that do not use a database. It counts and removes the demo users it
 * is given but does not know about workspaces: the cascade is covered by the
 * test against a real PostgreSQL.
 */
export class InMemoryDemoRepository implements DemoRepository {
  constructor(private readonly users: InMemoryUserRepository) {}

  async countUsersExpiringAfter(moment: Date): Promise<number> {
    return this.users
      .demoUserIds()
      .filter((id) => {
        const expiry = this.users.demoExpiryOf(id);
        return expiry !== null && new Date(expiry) > moment;
      }).length;
  }

  async purgeExpired(now: Date, limit: number): Promise<number> {
    const expired = this.users
      .demoUserIds()
      .filter((id) => {
        const expiry = this.users.demoExpiryOf(id);
        return expiry !== null && new Date(expiry) <= now;
      })
      .slice(0, limit);

    for (const id of expired) {
      this.users.remove(id);
    }

    return expired.length;
  }
}
