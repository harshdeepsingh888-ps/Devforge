/** What people may see about an assistant they let in. */
export interface Connection {
  id: string;
  workspaceId: string;
  workspaceName: string;
  clientName: string;
  lastUsedAt: string | null;
  createdAt: string;
}

export interface NewConnection {
  workspaceId: string;
  userId: string;
  /** The session that asks. */
  sessionId: string;
  clientName: string;
  clientHash: string;
  redirectUri: string;
  codeChallenge: string;
  /** Of the code. */
  expiresAt: Date;
}

/** The part that decides which tokens count. */
export interface ConnectionState {
  id: string;
  userId: string;
  workspaceId: string;
  clientName: string;
  clientHash: string;
  redirectUri: string;
  codeChallenge: string;
  generation: number;
  seenGeneration: number;
  renewedAt: Date;
  expiresAt: Date;
  lastUsedAt: Date | null;
}

export interface ConnectionRepository {
  /**
   * Refuses when the asking session has ended, when the person is not a member of
   * the workspace, and when they already have `limit` connections. Clears away the
   * person's expired ones, and an older one of the same assistant to that workspace.
   */
  create(
    connection: NewConnection,
    limit: number,
  ): Promise<{ id: string } | "SIGNED_OUT" | "NOT_A_MEMBER" | "TOO_MANY">;
  find(id: string): Promise<ConnectionState | null>;
  /** Moves on to the next generation. False when someone else already did. */
  renew(id: string, fromGeneration: number, now: Date, expiresAt: Date): Promise<boolean>;
  noteUse(id: string, generation: number, now: Date): Promise<void>;
  /** Those that were completed. */
  listForUser(userId: string): Promise<Connection[]>;
  end(id: string): Promise<void>;
  /** False when the person has no such connection. */
  endForUser(userId: string, id: string): Promise<boolean>;
}
