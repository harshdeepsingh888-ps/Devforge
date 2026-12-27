import { randomBytes } from "node:crypto";

import {
  WorkspaceNotFoundError,
  WorkspaceSlugAlreadyExistsError,
  WorkspaceMembershipAlreadyExistsError,
  WorkspaceMembershipNotFoundError,
  WorkspaceOwnerRequiredError,
  WorkspacePermissionDeniedError,
} from "../workspace.errors.js";
import type { WorkspaceRepository } from "../workspace.repository.js";
import type {
  Workspace,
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
}

export class WorkspaceService {
  constructor(private readonly repository: WorkspaceRepository) {}

  async createWorkspace(
    input: CreateWorkspaceParams,
  ): Promise<WorkspaceWithMembership> {
    const hasExplicitSlug = input.slug !== undefined && input.slug.trim().length > 0;
    const slug = slugify(hasExplicitSlug ? input.slug! : input.name);

    if (!slug) {
      throw new Error("Invalid workspace name or slug.");
    }

    const name = input.name.trim();
    const workspace = hasExplicitSlug
      ? await this.repository.create({ name, slug })
      : await this.createWithDerivedSlug(name, slug);

    const membership = await this.repository.addMember({
      workspaceId: workspace.id,
      userId: input.creatorUserId,
      role: "OWNER",
    });

    return {
      ...workspace,
      membership,
    };
  }

  /**
   * Slugs are unique across the whole server, but the creator only picked a
   * name, and any number of people may use the same one. When the plain slug
   * is taken, a random suffix is added. The repository's error decides, rather
   * than a lookup beforehand, so losing a race to the same slug is handled too.
   */
  private async createWithDerivedSlug(
    name: string,
    baseSlug: string,
  ): Promise<Workspace> {
    let slug = baseSlug;

    for (let attempt = 1; ; attempt += 1) {
      try {
        return await this.repository.create({ name, slug });
      } catch (error) {
        if (
          !(error instanceof WorkspaceSlugAlreadyExistsError) ||
          attempt >= MAX_DERIVED_SLUG_ATTEMPTS
        ) {
          throw error;
        }
        slug = `${baseSlug}-${randomBytes(3).toString("hex")}`;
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

    if (target.role === "OWNER") {
      await this.assertAnotherOwner(params.workspaceId);
    }

    const removed = await this.repository.removeMember(
      params.workspaceId,
      params.targetUserId,
    );

    if (!removed) {
      throw new WorkspaceMembershipNotFoundError();
    }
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
