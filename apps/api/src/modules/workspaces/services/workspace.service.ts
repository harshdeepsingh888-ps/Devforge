import { randomBytes } from "node:crypto";

import {
  InvalidNameError,
  WorkspaceNotFoundError,
  WorkspaceSlugAlreadyExistsError,
  WorkspaceMembershipAlreadyExistsError,
  WorkspaceMembershipNotFoundError,
  WorkspaceOwnerRequiredError,
  WorkspacePermissionDeniedError,
} from "../workspace.errors.js";
import type { WorkspaceRepository } from "../workspace.repository.js";
import type {
  CreateWorkspaceInput,
  WorkspaceMember,
  WorkspaceMemberWithUser,
  WorkspaceRole,
  WorkspaceWithMembership,
} from "../workspace.types.js";

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, "")
    .replace(/[\s_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function withRandomSuffix(base: string): string {
  return `${base}-${randomBytes(3).toString("hex")}`;
}

function isExplicitSlug(slug: string | undefined): slug is string {
  return slug !== undefined && slug.trim().length > 0;
}

/**
 * The slug for a new workspace or team: the one the client sent, or else one
 * derived from the name. Slugs are ASCII only, so a name written entirely in
 * another script, such as Hindi or Japanese, leaves nothing to derive from and
 * gets `<fallbackPrefix>-<random hex>` instead.
 */
export function chooseSlug(
  name: string,
  explicitSlug: string | undefined,
  fallbackPrefix: string,
): string {
  if (name.trim().length === 0) {
    throw new InvalidNameError("Name cannot be empty.");
  }

  if (isExplicitSlug(explicitSlug)) {
    const slug = slugify(explicitSlug);
    if (!slug) {
      throw new InvalidNameError("Slug must contain at least one letter (a-z) or digit.");
    }
    return slug;
  }

  const derived = slugify(name);
  if (derived) {
    return derived;
  }

  if (!/[\p{L}\p{N}]/u.test(name)) {
    throw new InvalidNameError("Name must contain at least one letter or digit.");
  }
  return withRandomSuffix(fallbackPrefix);
}

/**
 * How many slugs to try for a workspace named by its creator: the plain one,
 * then suffixed ones. A suffix has 16 million values, so a second collision is
 * already very unlikely; the limit only keeps the loop finite.
 */
const MAX_DERIVED_SLUG_ATTEMPTS = 5;

export interface CreateWorkspaceParams {
  name: string;
  slug?: string | undefined;
  creatorUserId: string;
}

export interface AddMemberParams {
  workspaceId: string;
  actorUserId: string;
  targetUserId: string;
  role: WorkspaceRole;
}

export interface ChangeMemberRoleParams {
  workspaceId: string;
  actorUserId: string;
  targetUserId: string;
  role: WorkspaceRole;
}

export interface RemoveMemberParams {
  workspaceId: string;
  actorUserId: string;
  targetUserId: string;
  /** Who gets their open items. Nobody when left out. */
  handOverTo?: string | undefined;
}

export class WorkspaceService {
  constructor(private readonly repository: WorkspaceRepository) {}

  async createWorkspace(
    input: CreateWorkspaceParams,
  ): Promise<WorkspaceWithMembership> {
    const slug = chooseSlug(input.name, input.slug, "workspace");
    const workspace = {
      name: input.name.trim(),
      slug,
      ownerUserId: input.creatorUserId,
    };

    return isExplicitSlug(input.slug)
      ? this.repository.create(workspace)
      : this.createWithDerivedSlug(workspace);
  }

  /**
   * Slugs are unique across the whole server, but the creator only picked a
   * name, and any number of people may use the same one. When the plain slug
   * is taken, a random suffix is added. The repository's error decides, rather
   * than a lookup beforehand, so losing a race to the same slug is handled too.
   */
  private async createWithDerivedSlug(
    workspace: CreateWorkspaceInput,
  ): Promise<WorkspaceWithMembership> {
    let slug = workspace.slug;

    for (let attempt = 1; ; attempt += 1) {
      try {
        return await this.repository.create({ ...workspace, slug });
      } catch (error) {
        if (
          !(error instanceof WorkspaceSlugAlreadyExistsError) ||
          attempt >= MAX_DERIVED_SLUG_ATTEMPTS
        ) {
          throw error;
        }
        slug = withRandomSuffix(workspace.slug);
      }
    }
  }

  async listUserWorkspaces(
    userId: string,
  ): Promise<WorkspaceWithMembership[]> {
    return this.repository.findForUser(userId);
  }

  async getWorkspaceForUser(
    workspaceId: string,
    userId: string,
  ): Promise<WorkspaceWithMembership> {
    const workspace = await this.repository.findById(workspaceId);
    if (!workspace) {
      throw new WorkspaceNotFoundError();
    }

    const membership = await this.repository.findMembership(
      workspaceId,
      userId,
    );
    if (!membership) {
      throw new WorkspaceNotFoundError();
    }

    return {
      ...workspace,
      membership,
    };
  }

  async addMember(
    params: AddMemberParams,
  ): Promise<WorkspaceMember> {
    const actorMembership = await this.repository.findMembership(
      params.workspaceId,
      params.actorUserId,
    );

    if (!actorMembership) {
      throw new WorkspaceNotFoundError();
    }

    // Only OWNER and ADMIN can invite/add workspace members
    if (actorMembership.role !== "OWNER" && actorMembership.role !== "ADMIN") {
      throw new WorkspaceNotFoundError();
    }

    // An ADMIN cannot assign the OWNER role (only an OWNER can grant OWNER role)
    if (actorMembership.role === "ADMIN" && params.role === "OWNER") {
      throw new WorkspacePermissionDeniedError("Only workspace OWNERs can assign the OWNER role.");
    }

    const existingMember = await this.repository.findMembership(
      params.workspaceId,
      params.targetUserId,
    );

    if (existingMember) {
      throw new WorkspaceMembershipAlreadyExistsError();
    }

    return this.repository.addMember({
      workspaceId: params.workspaceId,
      userId: params.targetUserId,
      role: params.role,
    });
  }

  async listWorkspaceMembers(
    workspaceId: string,
    actorUserId: string,
  ): Promise<WorkspaceMemberWithUser[]> {
    const membership = await this.repository.findMembership(
      workspaceId,
      actorUserId,
    );

    if (!membership) {
      throw new WorkspaceNotFoundError();
    }

    return this.repository.listMemberships(workspaceId);
  }

  /**
   * OWNER may set any role. ADMIN may set ADMIN, DEVELOPER or VIEWER, but
   * may neither grant OWNER nor touch an existing OWNER, and may change an
   * ADMIN's role only their own. That last rule mirrors removal: otherwise an
   * ADMIN could demote a peer to VIEWER and then remove them, getting around
   * the rule that ADMINs cannot remove ADMINs. Nobody may demote the
   * workspace's last OWNER.
   */
  async changeMemberRole(
    params: ChangeMemberRoleParams,
  ): Promise<WorkspaceMember> {
    const actor = await this.requireMembership(params.workspaceId, params.actorUserId);

    if (actor.role !== "OWNER" && actor.role !== "ADMIN") {
      throw new WorkspacePermissionDeniedError(
        "Only workspace OWNERs and ADMINs can change member roles.",
      );
    }

    const target = await this.repository.findMembership(
      params.workspaceId,
      params.targetUserId,
    );

    if (!target) {
      throw new WorkspaceMembershipNotFoundError();
    }

    if (actor.role === "ADMIN") {
      if (params.role === "OWNER") {
        throw new WorkspacePermissionDeniedError(
          "Only workspace OWNERs can grant the OWNER role.",
        );
      }

      if (target.role === "OWNER") {
        throw new WorkspacePermissionDeniedError(
          "Only workspace OWNERs can change an OWNER's role.",
        );
      }

      if (target.role === "ADMIN" && target.userId !== actor.userId) {
        throw new WorkspacePermissionDeniedError(
          "Only workspace OWNERs can change another ADMIN's role.",
        );
      }
    }

    if (target.role === "OWNER" && params.role !== "OWNER") {
      await this.assertAnotherOwner(params.workspaceId);
    }

    const updated = await this.repository.updateMemberRole(
      params.workspaceId,
      params.targetUserId,
      params.role,
    );

    if (!updated) {
      throw new WorkspaceMembershipNotFoundError();
    }

    return updated;
  }

  /**
   * Any member may remove themselves (leave). Beyond that, OWNER may remove
   * anyone and ADMIN may remove DEVELOPERs and VIEWERs. The last OWNER can
   * neither leave nor be removed.
   */
  async removeMember(params: RemoveMemberParams): Promise<void> {
    const actor = await this.requireMembership(params.workspaceId, params.actorUserId);

    const target = await this.repository.findMembership(
      params.workspaceId,
      params.targetUserId,
    );

    if (!target) {
      throw new WorkspaceMembershipNotFoundError();
    }

    const isLeaving = actor.userId === target.userId;

    if (!isLeaving) {
      if (actor.role === "ADMIN") {
        if (target.role === "OWNER" || target.role === "ADMIN") {
          throw new WorkspacePermissionDeniedError(
            "ADMINs can only remove DEVELOPERs and VIEWERs.",
          );
        }
      } else if (actor.role !== "OWNER") {
        throw new WorkspacePermissionDeniedError(
          "Only workspace OWNERs and ADMINs can remove other members.",
        );
      }
    }

    // Anyone may leave, but giving work to somebody is a change like any other.
    if (params.handOverTo !== undefined && actor.role === "VIEWER") {
      throw new WorkspacePermissionDeniedError("Action requires DEVELOPER or higher role.");
    }

    if (target.role === "OWNER") {
      await this.assertAnotherOwner(params.workspaceId);
    }

    const removed = await this.repository.removeMember(
      params.workspaceId,
      params.targetUserId,
      { actorUserId: params.actorUserId, handOverTo: params.handOverTo },
    );

    if (!removed) {
      throw new WorkspaceMembershipNotFoundError();
    }
  }

  /** To be asked before somebody is removed. */
  async countOpenItems(workspaceId: string, userId: string): Promise<number> {
    if (!(await this.repository.findMembership(workspaceId, userId))) {
      throw new WorkspaceMembershipNotFoundError();
    }
    return this.repository.countOpenItems(workspaceId, userId);
  }

  private async requireMembership(
    workspaceId: string,
    userId: string,
  ): Promise<WorkspaceMember> {
    const membership = await this.repository.findMembership(workspaceId, userId);

    if (!membership) {
      throw new WorkspaceNotFoundError();
    }

    return membership;
  }

  /**
   * Called only when the target is an OWNER, so a count above one means
   * somebody else holds the role too. The repository re-checks this inside
   * its transaction; this early check keeps the 409 path independent of
   * storage details.
   */
  private async assertAnotherOwner(workspaceId: string): Promise<void> {
    const owners = await this.repository.countMembersWithRole(workspaceId, "OWNER");

    if (owners <= 1) {
      throw new WorkspaceOwnerRequiredError();
    }
  }
}
