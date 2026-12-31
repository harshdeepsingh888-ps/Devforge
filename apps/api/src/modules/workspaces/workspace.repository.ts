import type {
  AddWorkspaceMemberInput,
  CreateWorkspaceInput,
  Workspace,
  WorkspaceMember,
  WorkspaceMemberWithUser,
  WorkspaceRole,
  WorkspaceWithMembership,
} from "./workspace.types.js";

export interface MemberRemoval {
  /** Who does it, for the history of the items. The member themself when left out. */
  actorUserId?: string | undefined;
  /** Who gets the open items. Nobody when left out. */
  handOverTo?: string | undefined;
}

export interface WorkspaceRepository {
  /**
   * Creates the workspace together with its first member, the OWNER, in one
   * step: if either write fails, neither is kept.
   *
   * Slugs are unique across the whole server. Throws
   * WorkspaceSlugAlreadyExistsError, with nothing written, when the slug is
   * taken, including when a concurrent create took it first.
   */
  create(
    input: CreateWorkspaceInput,
  ): Promise<WorkspaceWithMembership>;

  findById(
    workspaceId: string,
  ): Promise<Workspace | null>;

  findBySlug(
    slug: string,
  ): Promise<Workspace | null>;

  findForUser(
    userId: string,
  ): Promise<WorkspaceWithMembership[]>;

  addMember(
    input: AddWorkspaceMemberInput,
  ): Promise<WorkspaceMember>;

  findMembership(
    workspaceId: string,
    userId: string,
  ): Promise<WorkspaceMember | null>;

  /**
   * Removes the membership together with the member's footprint in that
   * workspace: their TeamMember rows for the workspace's teams and the
   * assignee of their open work items there, which go to `handOverTo` or to
   * nobody, with an entry in the history of each. What is finished stays in
   * their name. All of it happens atomically, so a removed member never
   * lingers on a team or on open work. Resolves false when there was no
   * membership. Throws, with nothing written, WorkspaceOwnerRequiredError if
   * the removal would leave the workspace without an OWNER, and
   * HandOverNotPossibleError unless `handOverTo` is another member who can edit.
   */
  removeMember(
    workspaceId: string,
    userId: string,
    removal?: MemberRemoval,
  ): Promise<boolean>;

  /** How much of a member's work a removal would hand over. */
  countOpenItems(workspaceId: string, userId: string): Promise<number>;

  /**
   * Resolves null when there is no membership. Throws
   * WorkspaceOwnerRequiredError, with nothing written, if the change would
   * demote the workspace's only OWNER.
   */
  updateMemberRole(
    workspaceId: string,
    userId: string,
    role: WorkspaceRole,
  ): Promise<WorkspaceMember | null>;

  countMembersWithRole(
    workspaceId: string,
    role: WorkspaceRole,
  ): Promise<number>;

  listMemberships(
    workspaceId: string,
  ): Promise<WorkspaceMemberWithUser[]>;
}
