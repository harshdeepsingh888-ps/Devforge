import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

import { prisma } from "../../../infrastructure/database/prisma.js";
import { EmailAlreadyRegisteredError } from "../auth.errors.js";
import { PrismaUserRepository } from "../repositories/prisma/prisma-user.repository.js";
import { RegistrationService } from "./registration.service.js";

test("of two registrations at once with one email, one is told that it is taken", async (t) => {
  const email = `at-once-${randomUUID()}@example.test`;
  t.after(async () => {
    await prisma.user.deleteMany({ where: { email } });
    await prisma.$disconnect();
  });

  // Both get past the look for an existing account before either is created.
  let waiting = 0;
  let goOn: () => void = () => {};
  const bothAreThere = new Promise<void>((resolve) => (goOn = resolve));
  const service = new RegistrationService({
    userRepository: new PrismaUserRepository(),
    passwordService: {
      hashPassword: async () => {
        if (++waiting === 2) goOn();
        await bothAreThere;
        return "hash";
      },
      verifyPassword: async () => false,
    },
  });
  const register = () => service.register({ email, password: "StrongPassword123", displayName: "Ada" });

  const results = await Promise.allSettled([register(), register()]);

  assert.equal(results.filter(({ status }) => status === "fulfilled").length, 1);
  const refused = results.find(({ status }) => status === "rejected") as PromiseRejectedResult;
  assert.ok(refused.reason instanceof EmailAlreadyRegisteredError, String(refused.reason));
  assert.equal(await prisma.user.count({ where: { email } }), 1);
});
