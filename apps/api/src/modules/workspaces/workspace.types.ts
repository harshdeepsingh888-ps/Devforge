export const WORKSPACE_ROLES = [
  "OWNER",
  "ADMIN",
  "DEVELOPER",
  "VIEWER",
] as const;

export type WorkspaceRole =
  (typeof WORKSPACE_ROLES)[number];

export const WORKSPACE_ROLE_HIERARCHY: Record<WorkspaceRole, number> = {
  OWNER: 4,
  ADMIN: 3,
  DEVELOPER: 2,
  VIEWER: 1,
};

export function hasMinimumRole(
  userRole: WorkspaceRole,
  requiredRole: WorkspaceRole,
): boolean {
  return (
    WORKSPACE_ROLE_HIERARCHY[userRole] >=
    WORKSPACE_ROLE_HIERARCHY[requiredRole]
  );
}

export const INVITATION_STATUSES = [
  "PENDING",
  "ACCEPTED",
  "EXPIRED",
  "REVOKED",
] as const;

export type InvitationStatus = (typeof INVITATION_STATUSES)[number];

export interface Workspace {
  id: string;
  name: string;
  slug: string;
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceMember {
  workspaceId: string;
  userId: string;
  role: WorkspaceRole;
  joinedAt: string;
}

export interface WorkspaceMemberUser {
  id: string;
  displayName: string;
  email: string;
  avatarUrl?: string | null | undefined;
}

export interface WorkspaceMemberWithUser extends WorkspaceMember {
  user: WorkspaceMemberUser;
}

export interface WorkspaceWithMembership
  extends Workspace {
  membership: WorkspaceMember;
}

export interface CreateWorkspaceInput {
  name: string;
  slug: string;
  ownerUserId: string;
}

export interface AddWorkspaceMemberInput {
  workspaceId: string;
  userId: string;
  role: WorkspaceRole;
}

export interface Team {
  id: string;
  workspaceId: string;
  name: string;
  slug: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateTeamInput {
  workspaceId: string;
  name: string;
  slug: string;
}

export interface TeamMember {
  teamId: string;
  userId: string;
  createdAt: string;
}

export interface AddTeamMemberInput {
  teamId: string;
  userId: string;
}

export interface WorkspaceInvitation {
  id: string;
  workspaceId: string;
  email: string;
  role: WorkspaceRole;
  tokenHash: string;
  status: InvitationStatus;
  expiresAt: string;
  invitedByUserId: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateInvitationInput {
  workspaceId: string;
  email: string;
  role: WorkspaceRole;
  tokenHash: string;
  expiresAt: string;
  invitedByUserId: string;
}

/**
 * Accepting an invitation flips its status to ACCEPTED and creates the
 * workspace membership. Repositories must perform both in one atomic unit.
 */
export interface AcceptInvitationInput {
  invitationId: string;
  membership: AddWorkspaceMemberInput;
}

export interface AcceptedInvitation {
  invitation: WorkspaceInvitation;
  membership: WorkspaceMember;
}
