export interface AuthUser {
  id: string;
  email: string;
  passwordHash: string;
  displayName: string;
  avatarUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PublicAuthUser {
  id: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateUserInput {
  email: string;
  passwordHash: string;
  displayName: string;
  /**
   * Only for the throwaway accounts made by "Try the demo": when they may be
   * deleted. Left out for every real account, which is never swept.
   */
  demoExpiresAt?: string | undefined;
}

export interface RegisterUserInput {
  email: string;
  password: string;
  displayName: string;
}
