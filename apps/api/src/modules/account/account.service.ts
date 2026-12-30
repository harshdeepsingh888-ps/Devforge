import type { AuthUser } from "../auth/auth.types.js";
import type { PasswordService } from "../auth/services/password.service.js";
import { notInDemo, samePassword, signedOut, wrongPassword } from "./account.errors.js";
import type { AccountRepository } from "./account.repository.js";

export interface Account {
  id: string;
  email: string;
  displayName: string;
  createdAt: string;
  /** A throwaway demo account: nobody knows its password, so it has none to change. */
  isDemo: boolean;
}

export interface AccountServiceDependencies {
  accounts: AccountRepository;
  passwords: PasswordService;
  isDemoEmail: (email: string) => boolean;
}

/** What people can do with their own account. */
export class AccountService {
  constructor(private readonly dependencies: AccountServiceDependencies) {}

  async get(userId: string): Promise<Account> {
    return this.toAccount(await this.find(userId));
  }

  async rename(userId: string, displayName: string): Promise<Account> {
    const user = await this.dependencies.accounts.rename(userId, displayName.trim());
    if (!user) throw signedOut();
    return this.toAccount(user);
  }

  /** Returns how many other sessions it ended. */
  async changePassword(input: {
    userId: string;
    sessionId: string;
    currentPassword: string;
    newPassword: string;
  }): Promise<number> {
    const { accounts, passwords, isDemoEmail } = this.dependencies;
    const user = await this.find(input.userId);
    if (isDemoEmail(user.email)) throw notInDemo();

    if (!(await passwords.verifyPassword(user.passwordHash, input.currentPassword))) {
      throw wrongPassword();
    }
    // Only after the check above, so this tells nothing to someone who guesses.
    if (input.newPassword === input.currentPassword) throw samePassword();

    const ended = await accounts.changePassword({
      userId: user.id,
      sessionId: input.sessionId,
      currentPasswordHash: user.passwordHash,
      newPasswordHash: await passwords.hashPassword(input.newPassword),
    });
    if (ended === null) throw signedOut();
    return ended;
  }

  private async find(userId: string): Promise<AuthUser> {
    const user = await this.dependencies.accounts.findById(userId);
    if (!user) throw signedOut();
    return user;
  }

  private toAccount(user: AuthUser): Account {
    return {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      createdAt: user.createdAt,
      isDemo: this.dependencies.isDemoEmail(user.email),
    };
  }
}
