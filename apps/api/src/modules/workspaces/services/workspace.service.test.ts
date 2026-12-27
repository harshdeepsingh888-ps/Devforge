import assert from "node:assert/strict";
import test from "node:test";

import { InMemoryWorkspaceRepository } from "../repositories/memory/in-memory-workspace.repository.js";
import {
  InvalidNameError,
  WorkspaceNotFoundError,
  WorkspaceSlugAlreadyExistsError,
  WorkspaceMembershipAlreadyExistsError,
  WorkspacePermissionDeniedError,
} from "../workspace.errors.js";
import { WorkspaceService, chooseSlug, slugify } from "./workspace.service.js";

test("slugify correctly formats workspace names and custom slugs", () => {
  assert.equal(slugify("DevForge SaaS Platform!"), "devforge-saas-platform");
  assert.equal(slugify("  My  Workspace _ 123 "), "my-workspace-123");
  assert.equal(slugify("---test--slug---"), "test-slug");
});

test("chooseSlug falls back for names in other scripts and rejects unusable input", () => {
  for (const name of ["कंपनी", "株式会社", "Компания", "١٢٣"]) {
    assert.match(chooseSlug(name, undefined, "team"), /^team-[0-9a-f]{6}$/);
  }

  // Whatever is left after dropping the other characters is still used.
  assert.equal(chooseSlug("कंपनी Labs", undefined, "team"), "labs");
  assert.equal(chooseSlug("कंपनी", "company", "team"), "company");

  for (const [name, slug] of [
    ["   ", undefined],
    ["   ", "company"],
    ["!!!", undefined],
    ["Company", "!!!"],
    ["Company", "कंपनी"],
  ] as const) {
    assert.throws(() => chooseSlug(name, slug, "team"), InvalidNameError);
  }
});

test("creates a workspace and automatically assigns creator as OWNER", async () => {
  const repository = new InMemoryWorkspaceRepository();
  const service = new WorkspaceService(repository);

  const result = await service.createWorkspace({
    name: "DevForge Engineering",
    creatorUserId: "user-owner-1",
  });

  assert.equal(result.name, "DevForge Engineering");
  assert.equal(result.slug, "devforge-engineering");
  assert.equal(result.membership.userId, "user-owner-1");
  assert.equal(result.membership.role, "OWNER");

  const fetched = await service.getWorkspaceForUser(
    result.id,
    "user-owner-1",
  );
  assert.equal(fetched.id, result.id);
});

test("prevents creating workspaces with duplicate slugs", async () => {
  const repository = new InMemoryWorkspaceRepository();
  const service = new WorkspaceService(repository);

  await service.createWorkspace({
    name: "DevForge",
    slug: "devforge",
    creatorUserId: "user-1",
  });

  await assert.rejects(
    async () => {
      await service.createWorkspace({
        name: "DevForge Alternate",
        slug: "devforge",
        creatorUserId: "user-2",
      });
    },
    WorkspaceSlugAlreadyExistsError,
  );
});

test("gives a workspace whose name is already used a suffixed slug, for the same and for another user", async () => {
  const service = new WorkspaceService(new InMemoryWorkspaceRepository());

  const first = await service.createWorkspace({ name: "Acme", creatorUserId: "user-1" });
  const sameUser = await service.createWorkspace({ name: "Acme", creatorUserId: "user-1" });
  // A blank slug counts as no slug.
  const otherUser = await service.createWorkspace({ name: "Acme", slug: " ", creatorUserId: "user-2" });

  assert.equal(first.slug, "acme");
  assert.match(sameUser.slug, /^acme-[0-9a-f]{6}$/);
  assert.match(otherUser.slug, /^acme-[0-9a-f]{6}$/);
  assert.notEqual(sameUser.slug, otherUser.slug);

  assert.equal(otherUser.name, "Acme");
  assert.equal(otherUser.membership.userId, "user-2");
  assert.equal(otherUser.membership.role, "OWNER");

  assert.deepEqual(
    (await service.listUserWorkspaces("user-1")).map(({ id }) => id).sort(),
    [first.id, sameUser.id].sort(),
  );
});

test("concurrent creates with the same name all succeed with different slugs", async () => {
  const service = new WorkspaceService(new InMemoryWorkspaceRepository());

  const created = await Promise.all(
    ["user-1", "user-1", "user-2", "user-3"].map((creatorUserId) =>
      service.createWorkspace({ name: "Acme", creatorUserId }),
    ),
  );

  assert.equal(new Set(created.map(({ slug }) => slug)).size, created.length);
});

test("tries another slug only when the slug was taken, and not forever", async () => {
  class FailingRepository extends InMemoryWorkspaceRepository {
    attempts = 0;

    constructor(private readonly failure: Error) {
      super();
    }

    override async create(): Promise<never> {
      this.attempts += 1;
      throw this.failure;
    }
  }

  const alwaysTaken = new FailingRepository(new WorkspaceSlugAlreadyExistsError());
  await assert.rejects(
    new WorkspaceService(alwaysTaken).createWorkspace({ name: "Acme", creatorUserId: "user-1" }),
    WorkspaceSlugAlreadyExistsError,
  );
  assert.equal(alwaysTaken.attempts, 5);

  const broken = new FailingRepository(new Error("database is down"));
  await assert.rejects(
    new WorkspaceService(broken).createWorkspace({ name: "Acme", creatorUserId: "user-1" }),
    /database is down/,
  );
  assert.equal(broken.attempts, 1);
});

test("lists workspaces belonging to a user", async () => {
  const repository = new InMemoryWorkspaceRepository();
  const service = new WorkspaceService(repository);

  const ws1 = await service.createWorkspace({
    name: "Primary Workspace",
    creatorUserId: "user-1",
  });

  const ws2 = await service.createWorkspace({
    name: "Secondary Workspace",
    creatorUserId: "user-2",
  });

  await service.addMember({
    workspaceId: ws2.id,
    actorUserId: "user-2",
    targetUserId: "user-1",
    role: "DEVELOPER",
  });

  const userWorkspaces = await service.listUserWorkspaces("user-1");
  assert.equal(userWorkspaces.length, 2);
  assert.equal(userWorkspaces[0]?.id, ws1.id);
  assert.equal(userWorkspaces[0]?.membership.role, "OWNER");
  assert.equal(userWorkspaces[1]?.id, ws2.id);
  assert.equal(userWorkspaces[1]?.membership.role, "DEVELOPER");
});

test("hides workspace details from non-members by throwing WorkspaceNotFoundError", async () => {
  const repository = new InMemoryWorkspaceRepository();
  const service = new WorkspaceService(repository);

  const workspace = await service.createWorkspace({
    name: "Secret Team Workspace",
    creatorUserId: "user-1",
  });

  await assert.rejects(
    async () => {
      await service.getWorkspaceForUser(workspace.id, "unauthorized-user");
    },
    WorkspaceNotFoundError,
  );
});

test("OWNER and ADMIN can add members with appropriate role permissions", async () => {
  const repository = new InMemoryWorkspaceRepository();
  const service = new WorkspaceService(repository);

  const workspace = await service.createWorkspace({
    name: "Team Space",
    creatorUserId: "owner-id",
  });

  // Owner adds an ADMIN
  const adminMember = await service.addMember({
    workspaceId: workspace.id,
    actorUserId: "owner-id",
    targetUserId: "admin-id",
    role: "ADMIN",
  });
  assert.equal(adminMember.role, "ADMIN");

  // ADMIN adds a DEVELOPER
  const devMember = await service.addMember({
    workspaceId: workspace.id,
    actorUserId: "admin-id",
    targetUserId: "dev-id",
    role: "DEVELOPER",
  });
  assert.equal(devMember.role, "DEVELOPER");

  // ADMIN attempts to appoint an OWNER -> throws WorkspacePermissionDeniedError
  await assert.rejects(
    async () => {
      await service.addMember({
        workspaceId: workspace.id,
        actorUserId: "admin-id",
        targetUserId: "other-id",
        role: "OWNER",
      });
    },
    WorkspacePermissionDeniedError,
  );

  // DEVELOPER attempts to add a member -> throws WorkspaceNotFoundError
  await assert.rejects(
    async () => {
      await service.addMember({
        workspaceId: workspace.id,
        actorUserId: "dev-id",
        targetUserId: "new-user-id",
        role: "VIEWER",
      });
    },
    WorkspaceNotFoundError,
  );
});

test("prevents adding duplicate members to the same workspace", async () => {
  const repository = new InMemoryWorkspaceRepository();
  const service = new WorkspaceService(repository);

  const workspace = await service.createWorkspace({
    name: "Team Space",
    creatorUserId: "owner-id",
  });

  await service.addMember({
    workspaceId: workspace.id,
    actorUserId: "owner-id",
    targetUserId: "member-id",
    role: "DEVELOPER",
  });

  await assert.rejects(
    async () => {
      await service.addMember({
        workspaceId: workspace.id,
        actorUserId: "owner-id",
        targetUserId: "member-id",
        role: "DEVELOPER",
      });
    },
    WorkspaceMembershipAlreadyExistsError,
  );
});
