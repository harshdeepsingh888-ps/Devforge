import { createHash, randomBytes } from "node:crypto";

import { AccountError, signedOut } from "../account/account.errors.js";
import type { UserRepository } from "../auth/repositories/user.repository.js";
import type { AccessKey, AccessKeyRepository, KeyHolder } from "./access-key.repository.js";

export const MAX_KEYS_PER_PERSON = 10;

/** Lets people and secret scanners recognise a leaked key. */
const PREFIX = "devforge_";
const KEY_FORMAT = /^devforge_[A-Za-z0-9_-]{43}$/;

// A plain hash is enough: unlike a password, 32 random bytes cannot be guessed.
const hash = (key: string): string => createHash("sha256").update(key).digest("hex");

export interface AccessKeyServiceDependencies {
  keys: AccessKeyRepository;
  users: Pick<UserRepository, "findById">;
  isDemoEmail: (email: string) => boolean;
}

/** Keys that let a tool act for one person in one workspace, only through /mcp. */
export class AccessKeyService {
  constructor(private readonly dependencies: AccessKeyServiceDependencies) {}

  /** The answer holds the key itself. It cannot be shown again. */
  async create(input: {
    userId: string;
    sessionId: string;
    workspaceId: string;
    name: string;
  }): Promise<AccessKey & { key: string }> {
    const user = await this.dependencies.users.findById(input.userId);
    if (!user) throw signedOut();
    if (this.dependencies.isDemoEmail(user.email)) {
      throw new AccountError("DEMO_ACCOUNT", 403, "A demo account cannot have access keys.");
    }

    const key = PREFIX + randomBytes(32).toString("base64url");
    const created = await this.dependencies.keys.create(
      { ...input, name: input.name.trim(), keyHash: hash(key) },
      MAX_KEYS_PER_PERSON,
    );

    if (created === "SIGNED_OUT") throw signedOut();
    if (created === "NOT_A_MEMBER") {
      throw new AccountError("WORKSPACE_NOT_FOUND", 404, "Workspace not found.");
    }
    if (created === "TOO_MANY") {
      throw new AccountError(
        "TOO_MANY_KEYS",
        409,
        `You can have ${MAX_KEYS_PER_PERSON} keys. Delete one you no longer use first.`,
      );
    }
    return { ...created, key };
  }

  list(userId: string): Promise<AccessKey[]> {
    return this.dependencies.keys.listForUser(userId);
  }

  async delete(userId: string, keyId: string): Promise<void> {
    if (!(await this.dependencies.keys.delete(userId, keyId))) {
      throw new AccountError("KEY_NOT_FOUND", 404, "This key does not exist any more.");
    }
  }

  async findHolder(key: string): Promise<KeyHolder | null> {
    return KEY_FORMAT.test(key) ? this.dependencies.keys.findHolder(hash(key)) : null;
  }
}
