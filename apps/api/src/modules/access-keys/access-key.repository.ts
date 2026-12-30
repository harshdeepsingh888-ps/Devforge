/** What people may see about a key. The key itself is shown once and not kept. */
export interface AccessKey {
  id: string;
  workspaceId: string;
  workspaceName: string;
  name: string;
  lastUsedAt: string | null;
  createdAt: string;
}

export interface NewAccessKey {
  workspaceId: string;
  userId: string;
  /** The session that asks. */
  sessionId: string;
  name: string;
  keyHash: string;
}

/** Whom a key acts for, and where. */
export interface KeyHolder {
  keyId: string;
  userId: string;
  workspaceId: string;
}

export interface AccessKeyRepository {
  /**
   * Refuses when the asking session has ended, when the person is not a member of
   * the workspace, and when they already have `limit` keys.
   */
  create(
    key: NewAccessKey,
    limit: number,
  ): Promise<AccessKey | "SIGNED_OUT" | "NOT_A_MEMBER" | "TOO_MANY">;
  listForUser(userId: string): Promise<AccessKey[]>;
  /** False when the person has no such key. */
  delete(userId: string, keyId: string): Promise<boolean>;
  /** Finds the holder and notes that the key was used. */
  findHolder(keyHash: string): Promise<KeyHolder | null>;
}
