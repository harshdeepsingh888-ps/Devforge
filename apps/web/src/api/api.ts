import { PAGE_SIZE, loadAllPages } from "../services/all-pages";
import {
  ApiError,
  apiFetch,
  logoutSession,
  refreshAuthSession,
  setStoredRefreshToken,
  setStoredToken,
} from "../services/api-client";

import type { DecisionText } from "../services/decisions";
import type { GithubRepository } from "../services/repositories";
import type { AuthorizationRequest } from "../services/authorization";
import type {
  AssistantAsking,
  AssistantConnection,
  AcceptedInvitation,
  ChangedItems,
  ItemsChange,
  AccessKey,
  Account,
  ItemThread,
  Comment,
  ConnectedRepositories,
  ConnectedRepository,
  CreatedInvitation,
  Decision,
  DecisionMove,
  DecisionRecord,
  DecisionSummary,
  DeliveryMetrics,
  InvitationPreview,
  Project,
  ProjectAbout,
  ProjectReleases,
  RecentRelease,
  ProjectStanding,
  ProjectStatus,
  Release,
  RepositoryWebhook,
  Team,
  UpdateWorkItemInput,
  WorkItem,
  WorkItemHistory,
  MyWork,
  Waiting,
  WorkspaceOverview,
  NewWorkItemInput,
  ItemRef,
  RecentEntry,
  SearchResult,
  Workflow,
  WorkflowDetails,
  Workspace,
  WorkspaceInvitation,
  WorkspaceMember,
  WorkspaceMembership,
  WorkspaceRole,
} from "../types/api.types";

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AuthenticationResult {
  user: AuthUser;
  accessToken: string;
  refreshToken: string;
}

/** A throwaway demo: a signed-in session plus where its board is. */
export interface DemoSession extends AuthenticationResult {
  workspaceId: string;
  projectId: string;
}

export const api = {
  /*
   * AUTH
   */

  async login(
    email: string,
    password: string,
  ): Promise<AuthenticationResult> {
    const result =
      await apiFetch<AuthenticationResult>(
        "/api/auth/login",
        {
          method: "POST",
          body: JSON.stringify({
            email,
            password,
          }),
        },
      );

    setStoredToken(result.accessToken);
    setStoredRefreshToken(result.refreshToken);

    return result;
  },

  async register(
    email: string,
    password: string,
    displayName: string,
  ): Promise<AuthenticationResult> {
    const result =
      await apiFetch<AuthenticationResult>(
        "/api/auth/register",
        {
          method: "POST",
          body: JSON.stringify({
            email,
            password,
            displayName,
          }),
        },
      );

    setStoredToken(result.accessToken);
    setStoredRefreshToken(result.refreshToken);

    return result;
  },

  /*
   * Makes a throwaway account with a filled-in workspace and signs in as it.
   * Fails with 404 when the server has the demo switched off.
   */
  async startDemo(): Promise<DemoSession> {
    const result = await apiFetch<DemoSession>("/api/demo/sessions", {
      method: "POST",
    });

    setStoredToken(result.accessToken);
    setStoredRefreshToken(result.refreshToken);

    return result;
  },

  async refreshSession(): Promise<string> {
    return refreshAuthSession();
  },

  /*
   * Revokes the server session, clears local tokens and notifies
   * auth-revoked listeners so the app returns to the sign-in screen.
   * Never throws: local sign-out succeeds even if the server is unreachable.
   */
  async logout(): Promise<void> {
    await logoutSession();
  },

  /*
   * YOUR ACCOUNT
   */

  async getAccount(): Promise<Account> {
    return apiFetch<Account>("/api/account");
  },

  async renameAccount(displayName: string): Promise<Account> {
    return apiFetch<Account>("/api/account", {
      method: "PATCH",
      body: JSON.stringify({ displayName }),
    });
  },

  async listAccessKeys(): Promise<AccessKey[]> {
    return apiFetch<AccessKey[]>("/api/account/keys");
  },

  /** The only answer that ever holds the key itself. */
  async createAccessKey(
    workspaceId: string,
    name: string,
  ): Promise<AccessKey & { key: string }> {
    return apiFetch("/api/account/keys", {
      method: "POST",
      body: JSON.stringify({ workspaceId, name }),
    });
  },

  async deleteAccessKey(keyId: string): Promise<void> {
    await apiFetch(`/api/account/keys/${keyId}`, { method: "DELETE" });
  },

  /** Null where this DevForge does not know its own address: then only keys work. */
  async listConnections(): Promise<AssistantConnection[] | null> {
    try {
      return await apiFetch<AssistantConnection[]>("/api/account/connections");
    } catch (error) {
      if (error instanceof ApiError && error.statusCode === 404) return null;
      throw error;
    }
  },

  async endConnection(connectionId: string): Promise<void> {
    await apiFetch(`/api/account/connections/${connectionId}`, { method: "DELETE" });
  },

  /** What an assistant asks for, checked by the server. */
  async readAuthorization(request: AuthorizationRequest): Promise<AssistantAsking> {
    return apiFetch("/api/oauth/request", { method: "POST", body: JSON.stringify(request) });
  },

  /** Returns where the browser has to go with the answer. */
  async allowAssistant(
    workspaceId: string,
    request: AuthorizationRequest,
  ): Promise<{ continueTo: string }> {
    return apiFetch("/api/oauth/approve", {
      method: "POST",
      body: JSON.stringify({ workspaceId, request }),
    });
  },

  /** This session stays signed in; every other one ends, and assistants are disconnected. */
  async changePassword(
    currentPassword: string,
    newPassword: string,
  ): Promise<{ endedSessions: number; deletedKeys: number; endedConnections: number }> {
    return apiFetch("/api/account/password", {
      method: "POST",
      body: JSON.stringify({ currentPassword, newPassword }),
    });
  },

  /*
   * WORKSPACES
   */

  async getWorkspaces(): Promise<Workspace[]> {
    return apiFetch<Workspace[]>(
      "/api/workspaces",
    );
  },

  async createWorkspace(
    name: string,
  ): Promise<Workspace> {
    return apiFetch<Workspace>(
      "/api/workspaces",
      {
        method: "POST",
        body: JSON.stringify({
          name,
        }),
      },
    );
  },

  /*
   * PROJECTS
   */

  async getProjects(
    workspaceId: string,
  ): Promise<Project[]> {
    return apiFetch<Project[]>(
      `/api/workspaces/${workspaceId}/projects`,
    );
  },

  async createProject(
    workspaceId: string,
    name: string,
    description?: string,
  ): Promise<Project> {
    return apiFetch<Project>(
      `/api/workspaces/${workspaceId}/projects`,
      {
        method: "POST",
        body: JSON.stringify({
          name,
          description,
        }),
      },
    );
  },

  async renameProject(workspaceId: string, projectId: string, name: string): Promise<Project> {
    return apiFetch<Project>(`/api/workspaces/${workspaceId}/projects/${projectId}`, {
      method: "PATCH",
      body: JSON.stringify({ name }),
    });
  },

  /** Refused with the text of now when somebody changed it after `seenVersion`. */
  async describeProject(
    workspaceId: string,
    projectId: string,
    description: string,
    seenVersion: string,
  ): Promise<ProjectAbout> {
    return apiFetch<ProjectAbout>(
      `/api/workspaces/${workspaceId}/projects/${projectId}/description`,
      { method: "PUT", body: JSON.stringify({ description, seenVersion }) },
    );
  },

  async updateProjectStatus(
    workspaceId: string,
    projectId: string,
    status: ProjectStatus,
  ): Promise<Project> {
    return apiFetch<Project>(
      `/api/workspaces/${workspaceId}/projects/${projectId}/status`,
      {
        method: "PATCH",
        body: JSON.stringify({ status }),
      },
    );
  },

  async archiveProject(
    workspaceId: string,
    projectId: string,
  ): Promise<Project> {
    return this.updateProjectStatus(workspaceId, projectId, "ARCHIVED");
  },

  async restoreProject(
    workspaceId: string,
    projectId: string,
  ): Promise<Project> {
    return this.updateProjectStatus(workspaceId, projectId, "ACTIVE");
  },

  async deleteProject(
    workspaceId: string,
    projectId: string,
  ): Promise<void> {
    return apiFetch<void>(
      `/api/workspaces/${workspaceId}/projects/${projectId}`,
      {
        method: "DELETE",
      },
    );
  },

  /*
   * WORK ITEMS
   */

  /** All of them: the board and its counts would be wrong with only a part. */
  async getWorkItems(
    workspaceId: string,
    projectId: string,
  ): Promise<WorkItem[]> {
    return loadAllPages((page) =>
      apiFetch<WorkItem[]>(
        `/api/workspaces/${workspaceId}/projects/${projectId}/work-items?limit=${PAGE_SIZE}&page=${page}`,
      ),
    );
  },

  /** Nobody will do it. The reason is kept as a comment. */
  async dropWorkItem(workspaceId: string, itemId: string, reason: string): Promise<WorkItem> {
    return apiFetch<WorkItem>(`/api/workspaces/${workspaceId}/work-items/${itemId}/drop`, {
      method: "POST",
      body: JSON.stringify(reason ? { reason } : {}),
    });
  },

  async moveToProject(workspaceId: string, itemId: string, projectId: string): Promise<WorkItem> {
    return apiFetch<WorkItem>(`/api/workspaces/${workspaceId}/work-items/${itemId}/project`, {
      method: "POST",
      body: JSON.stringify({ projectId }),
    });
  },

  async getWorkItem(workspaceId: string, itemId: string): Promise<WorkItem> {
    return apiFetch<WorkItem>(`/api/workspaces/${workspaceId}/work-items/${itemId}`);
  },

  async createWorkItem(
    workspaceId: string,
    projectId: string,
    item: NewWorkItemInput,
  ): Promise<WorkItem> {
    return apiFetch<WorkItem>(
      `/api/workspaces/${workspaceId}/projects/${projectId}/work-items`,
      { method: "POST", body: JSON.stringify(item) },
    );
  },

  /** Something to think about, which is not work yet. */
  async createIdea(workspaceId: string, projectId: string, title: string): Promise<WorkItem> {
    return apiFetch<WorkItem>(
      `/api/workspaces/${workspaceId}/projects/${projectId}/work-items`,
      { method: "POST", body: JSON.stringify({ type: "TASK", title, isIdea: true }) },
    );
  },

  async deleteWorkItem(
    workspaceId: string,
    projectId: string,
    workItemId: string,
  ): Promise<void> {
    return apiFetch<void>(
      `/api/workspaces/${workspaceId}/projects/${projectId}/work-items/${workItemId}`,
      {
        method: "DELETE",
      },
    );
  },

  /*
   * WORKFLOWS & TRANSITIONS
   */

  async getWorkflows(workspaceId: string): Promise<Workflow[]> {
    return apiFetch<Workflow[]>(`/api/workspaces/${workspaceId}/workflows`);
  },

  /** Adds "In Review" for every project of the workspace. Answers with the whole workflow. */
  async addReviewState(workspaceId: string, workflowId: string): Promise<WorkflowDetails> {
    return apiFetch<WorkflowDetails>(
      `/api/workspaces/${workspaceId}/workflows/${workflowId}/review-state`,
      { method: "POST" },
    );
  },

  async getWorkflowDetails(
    workspaceId: string,
    workflowId: string,
  ): Promise<WorkflowDetails> {
    return apiFetch<WorkflowDetails>(
      `/api/workspaces/${workspaceId}/workflows/${workflowId}`,
    );
  },

  async transitionWorkItem(
    workspaceId: string,
    workItemId: string,
    targetStateId: string,
  ): Promise<WorkItem> {
    return apiFetch<WorkItem>(
      `/api/workspaces/${workspaceId}/work-items/${workItemId}/transition`,
      {
        method: "POST",
        body: JSON.stringify({ targetStateId }),
      },
    );
  },

  /*
   * INSPECTOR & DETAILS
   */

  async updateWorkItem(
    workspaceId: string,
    workItemId: string,
    updates: UpdateWorkItemInput,
    projectId?: string,
  ): Promise<WorkItem> {
    const url = projectId
      ? `/api/workspaces/${workspaceId}/projects/${projectId}/work-items/${workItemId}`
      : `/api/workspaces/${workspaceId}/work-items/${workItemId}`;

    return apiFetch<WorkItem>(url, {
      method: "PATCH",
      body: JSON.stringify(updates),
    });
  },

  /** One change to up to 50 items of a project. */
  async changeWorkItems(
    workspaceId: string,
    projectId: string,
    itemIds: readonly string[],
    change: ItemsChange,
    /** Who had each item on the screen, by its id. */
    seenAssignees?: Record<string, string | null>,
  ): Promise<ChangedItems> {
    return apiFetch<ChangedItems>(
      `/api/workspaces/${workspaceId}/projects/${projectId}/work-items/change`,
      { method: "POST", body: JSON.stringify({ itemIds, change, seenAssignees }) },
    );
  },

  /** Says that an item waits for another one of its project, or no longer does. */
  async changeBlocker(
    workspaceId: string,
    workItemId: string,
    blockerId: string,
    isBlocked: boolean,
  ): Promise<WorkItem> {
    const url = `/api/workspaces/${workspaceId}/work-items/${workItemId}/blockers`;
    return isBlocked
      ? apiFetch<WorkItem>(url, { method: "POST", body: JSON.stringify({ blockerId }) })
      : apiFetch<WorkItem>(`${url}/${blockerId}`, { method: "DELETE" });
  },

  async getComments(
    workspaceId: string,
    workItemId: string,
  ): Promise<Comment[]> {
    return apiFetch<Comment[]>(
      `/api/workspaces/${workspaceId}/work-items/${workItemId}/comments`,
    );
  },

  async addComment(
    workspaceId: string,
    workItemId: string,
    content: string,
    needsAnswer = false,
  ): Promise<Comment> {
    return apiFetch<Comment>(
      `/api/workspaces/${workspaceId}/work-items/${workItemId}/comments`,
      {
        method: "POST",
        body: JSON.stringify({ content, needsAnswer }),
      },
    );
  },

  /** The question was answered elsewhere, or needs no answer any more. */
  async settleQuestion(workspaceId: string, commentId: string): Promise<Comment> {
    return apiFetch<Comment>(`/api/workspaces/${workspaceId}/comments/${commentId}/answered`, {
      method: "POST",
    });
  },

  async updateComment(
    workspaceId: string,
    commentId: string,
    content: string,
  ): Promise<Comment> {
    return apiFetch<Comment>(`/api/workspaces/${workspaceId}/comments/${commentId}`, {
      method: "PATCH",
      body: JSON.stringify({ content }),
    });
  },

  async deleteComment(workspaceId: string, commentId: string): Promise<void> {
    await apiFetch(`/api/workspaces/${workspaceId}/comments/${commentId}`, {
      method: "DELETE",
    });
  },

  async getWorkItemHistory(
    workspaceId: string,
    workItemId: string,
  ): Promise<WorkItemHistory[]> {
    return apiFetch<WorkItemHistory[]>(
      `/api/workspaces/${workspaceId}/work-items/${workItemId}/history`,
    );
  },

  async getRepositories(workspaceId: string): Promise<ConnectedRepositories> {
    return apiFetch<ConnectedRepositories>(`/api/workspaces/${workspaceId}/repositories`);
  },

  async connectRepository(
    workspaceId: string,
    { name, url }: GithubRepository,
    projectId: string | null,
  ): Promise<Pick<ConnectedRepository, "id">> {
    return apiFetch(`/api/workspaces/${workspaceId}/repositories`, {
      method: "POST",
      body: JSON.stringify({ name, externalId: name, url, projectId }),
    });
  },

  /** Asks GitHub for commits whose push never reached this server. */
  async fetchMissedCommits(
    workspaceId: string,
    repositoryId: string,
  ): Promise<{ newCommits: number; pullRequests?: number }> {
    return apiFetch(
      `/api/workspaces/${workspaceId}/repositories/${repositoryId}/missed-commits`,
      { method: "POST" },
    );
  },

  async setRepositoryProject(
    workspaceId: string,
    repositoryId: string,
    projectId: string | null,
  ): Promise<void> {
    await apiFetch(`/api/workspaces/${workspaceId}/repositories/${repositoryId}`, {
      method: "PATCH",
      body: JSON.stringify({ projectId }),
    });
  },

  /** Items then move in the name of whoever switches it on. */
  async setCommitsMoveItems(
    workspaceId: string,
    repositoryId: string,
    movesItems: boolean,
  ): Promise<void> {
    await apiFetch(`/api/workspaces/${workspaceId}/repositories/${repositoryId}`, {
      method: "PATCH",
      body: JSON.stringify({ movesItems }),
    });
  },

  async removeRepository(workspaceId: string, repositoryId: string): Promise<void> {
    await apiFetch(`/api/workspaces/${workspaceId}/repositories/${repositoryId}`, {
      method: "DELETE",
    });
  },

  /** Contains the secret: ask only when someone wants to see it. */
  async getRepositoryWebhook(
    workspaceId: string,
    repositoryId: string,
  ): Promise<RepositoryWebhook> {
    return apiFetch<RepositoryWebhook>(
      `/api/workspaces/${workspaceId}/repositories/${repositoryId}/webhook`,
    );
  },

  /** Newest first, without the text. */
  async getDecisions(workspaceId: string): Promise<DecisionSummary[]> {
    return apiFetch<DecisionSummary[]>(`/api/workspaces/${workspaceId}/adrs`);
  },

  async getDecision(workspaceId: string, decisionId: string): Promise<Decision> {
    return apiFetch<Decision>(`/api/workspaces/${workspaceId}/adrs/${decisionId}`);
  },

  async createDecision(
    workspaceId: string,
    input: DecisionText & { projectId: string | null },
  ): Promise<DecisionRecord> {
    return apiFetch<DecisionRecord>(`/api/workspaces/${workspaceId}/adrs`, {
      method: "POST",
      body: JSON.stringify(input),
    });
  },

  async updateDecision(
    workspaceId: string,
    decisionId: string,
    text: DecisionText,
  ): Promise<DecisionRecord> {
    return apiFetch<DecisionRecord>(`/api/workspaces/${workspaceId}/adrs/${decisionId}`, {
      method: "PATCH",
      body: JSON.stringify(text),
    });
  },

  async moveDecision(
    workspaceId: string,
    decisionId: string,
    move: DecisionMove,
  ): Promise<DecisionRecord> {
    return apiFetch<DecisionRecord>(
      `/api/workspaces/${workspaceId}/adrs/${decisionId}/${move}`,
      { method: "POST" },
    );
  },

  async linkDecision(
    workspaceId: string,
    decisionId: string,
    workItemId: string,
  ): Promise<void> {
    await apiFetch(`/api/workspaces/${workspaceId}/architecture/links/adr-work-item`, {
      method: "POST",
      body: JSON.stringify({ adrId: decisionId, workItemId }),
    });
  },

  async unlinkDecision(
    workspaceId: string,
    decisionId: string,
    workItemId: string,
  ): Promise<void> {
    await apiFetch(
      `/api/workspaces/${workspaceId}/adrs/${decisionId}/work-items/${workItemId}`,
      { method: "DELETE" },
    );
  },

  async getDeliveryMetrics(
    workspaceId: string,
    days: number,
  ): Promise<DeliveryMetrics> {
    return apiFetch<DeliveryMetrics>(
      `/api/workspaces/${workspaceId}/delivery-metrics?days=${days}`,
    );
  },

  /** Newest first, at most 50. */
  async getReleases(workspaceId: string, days: number): Promise<Release[]> {
    return apiFetch<Release[]>(
      `/api/workspaces/${workspaceId}/releases?days=${days}`,
    );
  },

  async search(workspaceId: string, text: string): Promise<SearchResult> {
    return apiFetch<SearchResult>(
      `/api/workspaces/${workspaceId}/search?${new URLSearchParams({ text }).toString()}`,
    );
  },

  /** Those of the keys that belong to an item. */
  async getItemRefs(workspaceId: string, keys: readonly string[]): Promise<ItemRef[]> {
    return apiFetch<ItemRef[]>(
      `/api/workspaces/${workspaceId}/item-refs?${new URLSearchParams({ keys: keys.join(",") }).toString()}`,
    );
  },

  /** The signed-in person's own unfinished items, from all projects. */
  async getMyWork(workspaceId: string): Promise<MyWork> {
    return apiFetch<MyWork>(`/api/workspaces/${workspaceId}/my-work`);
  },

  /** What waits for the signed-in person, in every project. */
  async getWaiting(workspaceId: string): Promise<Waiting> {
    return apiFetch<Waiting>(`/api/workspaces/${workspaceId}/waiting`);
  },

  /** Where every project of the workspace stands. */
  async getOverview(workspaceId: string): Promise<WorkspaceOverview> {
    return apiFetch<WorkspaceOverview>(`/api/workspaces/${workspaceId}/overview`);
  },

  async getProjectStanding(
    workspaceId: string,
    projectId: string,
  ): Promise<ProjectStanding> {
    return apiFetch<ProjectStanding>(
      `/api/workspaces/${workspaceId}/projects/${projectId}/standing`,
    );
  },

  /** Versions released by hand, of all projects. Newest first, at most 50. */
  async getRecentReleases(workspaceId: string, days: number): Promise<RecentRelease[]> {
    return apiFetch<RecentRelease[]>(
      `/api/workspaces/${workspaceId}/project-releases?days=${days}`,
    );
  },

  async getProjectReleases(workspaceId: string, projectId: string): Promise<ProjectReleases> {
    return apiFetch<ProjectReleases>(
      `/api/workspaces/${workspaceId}/projects/${projectId}/releases`,
    );
  },

  /** Everything finished that is in no release yet goes into this one. */
  async addProjectRelease(
    workspaceId: string,
    projectId: string,
    name: string,
  ): Promise<ProjectReleases> {
    return apiFetch<ProjectReleases>(
      `/api/workspaces/${workspaceId}/projects/${projectId}/releases`,
      { method: "POST", body: JSON.stringify({ name }) },
    );
  },

  async removeProjectRelease(
    workspaceId: string,
    projectId: string,
    releaseId: string,
  ): Promise<void> {
    await apiFetch(
      `/api/workspaces/${workspaceId}/projects/${projectId}/releases/${releaseId}`,
      { method: "DELETE" },
    );
  },

  /** What happened, further back than the standing tells. */
  async getProjectChanges(
    workspaceId: string,
    projectId: string,
    limit: number,
  ): Promise<{ entries: RecentEntry[]; hasMore: boolean }> {
    return apiFetch<{ entries: RecentEntry[]; hasMore: boolean }>(
      `/api/workspaces/${workspaceId}/projects/${projectId}/changes?limit=${limit}`,
    );
  },

  /** Answers with where the project stands now. */
  async leaveProjectNote(
    workspaceId: string,
    projectId: string,
    content: string,
  ): Promise<ProjectStanding> {
    return apiFetch<ProjectStanding>(
      `/api/workspaces/${workspaceId}/projects/${projectId}/notes`,
      { method: "POST", body: JSON.stringify({ content }) },
    );
  },

  async getItemThread(
    workspaceId: string,
    workItemId: string,
  ): Promise<ItemThread> {
    return apiFetch<ItemThread>(
      `/api/workspaces/${workspaceId}/work-items/${workItemId}/thread`,
    );
  },

  async getWorkspaceMembers(workspaceId: string): Promise<WorkspaceMember[]> {
    return apiFetch<WorkspaceMember[]>(`/api/workspaces/${workspaceId}/members`);
  },

  async updateMemberRole(
    workspaceId: string,
    userId: string,
    role: WorkspaceRole,
  ): Promise<WorkspaceMembership> {
    return apiFetch<WorkspaceMembership>(
      `/api/workspaces/${workspaceId}/members/${userId}`,
      {
        method: "PATCH",
        body: JSON.stringify({ role }),
      },
    );
  },

  /** Removes a member, or leaves the workspace when userId is the caller's own id. */
  /** Their open items go to `handOverTo`, or to nobody. */
  async removeMember(workspaceId: string, userId: string, handOverTo?: string): Promise<void> {
    const query = handOverTo ? `?handOverTo=${encodeURIComponent(handOverTo)}` : "";
    return apiFetch<void>(`/api/workspaces/${workspaceId}/members/${userId}${query}`, {
      method: "DELETE",
    });
  },

  async countOpenItems(workspaceId: string, userId: string): Promise<number> {
    const { count } = await apiFetch<{ count: number }>(
      `/api/workspaces/${workspaceId}/members/${userId}/open-items`,
    );
    return count;
  },

  async getTeams(workspaceId: string): Promise<Team[]> {
    return apiFetch<Team[]>(`/api/workspaces/${workspaceId}/teams`);
  },

  async createTeam(workspaceId: string, name: string): Promise<Team> {
    return apiFetch<Team>(`/api/workspaces/${workspaceId}/teams`, {
      method: "POST",
      body: JSON.stringify({ name }),
    });
  },

  /*
   * INVITATIONS
   *
   * Tokens are sent in request bodies only; the API logs request URLs.
   */

  async getInvitations(workspaceId: string): Promise<WorkspaceInvitation[]> {
    return apiFetch<WorkspaceInvitation[]>(
      `/api/workspaces/${workspaceId}/invitations`,
    );
  },

  async createInvitation(
    workspaceId: string,
    input: { email: string; role: WorkspaceRole; expiresInDays?: number },
  ): Promise<CreatedInvitation> {
    return apiFetch<CreatedInvitation>(
      `/api/workspaces/${workspaceId}/invitations`,
      {
        method: "POST",
        body: JSON.stringify(input),
      },
    );
  },

  async revokeInvitation(
    workspaceId: string,
    invitationId: string,
  ): Promise<WorkspaceInvitation> {
    return apiFetch<WorkspaceInvitation>(
      `/api/workspaces/${workspaceId}/invitations/${invitationId}`,
      { method: "DELETE" },
    );
  },

  async lookupInvitation(token: string): Promise<InvitationPreview> {
    return apiFetch<InvitationPreview>("/api/invitations/lookup", {
      method: "POST",
      body: JSON.stringify({ token }),
    });
  },

  async acceptInvitation(token: string): Promise<AcceptedInvitation> {
    return apiFetch<AcceptedInvitation>("/api/invitations/accept", {
      method: "POST",
      body: JSON.stringify({ token }),
    });
  },
};