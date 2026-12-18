import { randomUUID } from "node:crypto";

import type {
  AuthUser,
  CreateUserInput,
} from "../../auth.types.js";
import type { UserRepository } from "../user.repository.js";

export class InMemoryUserRepository
  implements UserRepository
{
  private readonly users = new Map<string, AuthUser>();
  private readonly demoExpiries = new Map<string, string>();

  async create(
    input: CreateUserInput,
  ): Promise<AuthUser> {
    const timestamp = new Date().toISOString();

    const user: AuthUser = {
      id: randomUUID(),
      email: input.email,
      passwordHash: input.passwordHash,
      displayName: input.displayName,
      avatarUrl: null,
      createdAt: timestamp,
      updatedAt: timestamp,
    };

    this.users.set(user.id, user);

    if (input.demoExpiresAt !== undefined) {
      this.demoExpiries.set(user.id, input.demoExpiresAt);
    }

    return user;
  }

  /** Test support: when a throwaway demo account expires, if it is one. */
  demoExpiryOf(userId: string): string | null {
    return this.demoExpiries.get(userId) ?? null;
  }

  /** Test support: ids of the demo accounts, expired or not. */
  demoUserIds(): string[] {
    return [...this.demoExpiries.keys()];
  }

  /** Test support: removes a user, as the sweep of expired demos does. */
  remove(userId: string): void {
    this.users.delete(userId);
    this.demoExpiries.delete(userId);
  }

  async findByEmail(
    email: string,
  ): Promise<AuthUser | null> {
    const normalizedEmail = email.trim().toLowerCase();

    for (const user of this.users.values()) {
      if (user.email === normalizedEmail) {
        return user;
      }
    }

    return null;
  }

  async findById(
    userId: string,
  ): Promise<AuthUser | null> {
    return this.users.get(userId) ?? null;
  }
}
