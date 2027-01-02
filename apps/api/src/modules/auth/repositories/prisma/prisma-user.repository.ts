import type { PrismaClient } from "../../../../generated/prisma/client.js";
import { prisma } from "../../../../infrastructure/database/prisma.js";
import { EmailAlreadyRegisteredError } from "../../auth.errors.js";
import type {
  AuthUser,
  CreateUserInput,
} from "../../auth.types.js";
import { toAuthUser } from "../../mappers/user.mapper.js";
import type { UserRepository } from "../user.repository.js";

type UserDatabaseClient = Pick<PrismaClient, "user">;

export class PrismaUserRepository
  implements UserRepository
{
  constructor(
    private readonly database: UserDatabaseClient = prisma,
  ) {}

  async create(
    input: CreateUserInput,
  ): Promise<AuthUser> {
    const user = await this.database.user
      .create({
        data: {
          email: input.email,
          passwordHash: input.passwordHash,
          displayName: input.displayName,
          ...(input.demoExpiresAt !== undefined && {
            demoExpiresAt: new Date(input.demoExpiresAt),
          }),
        },
      })
      .catch((error: unknown) => {
        // Two requests at once: both found the address free, and one was faster.
        // The address is the only thing here that has to be unique.
        if ((error as { code?: unknown } | null)?.code === "P2002") {
          throw new EmailAlreadyRegisteredError();
        }
        throw error;
      });

    return toAuthUser(user);
  }

  async findByEmail(
    email: string,
  ): Promise<AuthUser | null> {
    const user = await this.database.user.findUnique({
      where: {
        email,
      },
    });

    return user ? toAuthUser(user) : null;
  }

  async findById(
    userId: string,
  ): Promise<AuthUser | null> {
    const user = await this.database.user.findUnique({
      where: {
        id: userId,
      },
    });

    return user ? toAuthUser(user) : null;
  }
}
