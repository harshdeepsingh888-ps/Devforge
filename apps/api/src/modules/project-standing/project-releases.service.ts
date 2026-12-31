import type { ProjectRepository } from "../projects/project.repository.js";
import type { UserRepository } from "../auth/repositories/user.repository.js";
import type { WorkItemRepository } from "../work-management/repositories/work-item.repository.js";
import type { WorkflowRepository } from "../work-management/repositories/workflow.repository.js";
import { resolvePeople } from "../work-management/work-management.people.js";
import type { WorkItem } from "../work-management/work-management.types.js";
import { hasMinimumRole, type WorkspaceRole } from "../workspaces/workspace.types.js";
import { notReleased, type ProjectRelease, type ProjectReleaseRepository } from "./project-release.repository.js";
import { sortOut } from "./project-standing.service.js";

export const RELEASE_NAME_LIMIT = 50;
/** Enough to read, as with deployments. */
const RECENT_LIMIT = 50;

interface Signed {
  by: string | null;
  byAssistant: boolean;
  assistantName: string | null;
}

/** One release among those of all projects. */
export interface RecentRelease extends Signed {
  id: string;
  name: string;
  releasedAt: string;
  projectId: string;
  projectName: string;
  itemCount: number;
}

interface ReleasedItem {
  id: string;
  key: string;
  title: string;
}

/** What went out with which version, and what is finished but did not go out yet. */
export interface ProjectReleases {
  unreleased: ReleasedItem[];
  /** Newest first. */
  releases: (Signed & {
    id: string;
    name: string;
    releasedAt: string;
    /** Whoever made it, or an admin. */
    canRemove: boolean;
    items: ReleasedItem[];
  })[];
}

interface Viewer {
  workspaceId: string;
  projectId: string;
  userId: string;
  role: WorkspaceRole;
}

export class ProjectReleasesService {
  constructor(
    private readonly deps: {
      projects: Pick<ProjectRepository, "findById" | "findAllByWorkspaceId">;
      workItems: Pick<WorkItemRepository, "findByWorkspace">;
      workflows: Pick<WorkflowRepository, "findStatesByWorkflow">;
      users: Pick<UserRepository, "findById">;
      releases: ProjectReleaseRepository;
    },
  ) {}

  /** Null when the workspace has no such project. */
  async list(viewer: Viewer): Promise<ProjectReleases | null> {
    const { workspaceId, projectId, userId, role } = viewer;
    if (!(await this.deps.projects.findById(workspaceId, projectId))) return null;

    const [items, releases] = await Promise.all([
      this.deps.workItems.findByWorkspace(workspaceId, projectId),
      this.deps.releases.findByProject(workspaceId, projectId),
    ]);
    const [done, sign] = await Promise.all([this.doneOf(items), this.signerOf(releases)]);
    const describe = (some: readonly WorkItem[]): ReleasedItem[] =>
      [...some]
        .sort((a, b) => a.number - b.number)
        .map(({ id, key, title }) => ({ id, key, title }));

    return {
      unreleased: describe(notReleased(done, releases)),
      releases: releases.map((release) => {
        const inside = new Set(release.itemIds);
        return {
          id: release.id,
          name: release.name,
          releasedAt: release.createdAt,
          ...sign(release),
          canRemove: hasMinimumRole(role, "ADMIN") || release.authorUserId === userId,
          items: describe(items.filter(({ id }) => inside.has(id))),
        };
      }),
    };
  }

  /** What went out lately, of all projects, newest first. */
  async listRecent(workspaceId: string, since: Date): Promise<RecentRelease[]> {
    const [projects, releases] = await Promise.all([
      this.deps.projects.findAllByWorkspaceId(workspaceId),
      this.deps.releases.findRecent(workspaceId, { since, limit: RECENT_LIMIT }),
    ]);
    const [counts, sign] = await Promise.all([
      this.deps.releases.countItems(releases.map(({ id }) => id)),
      this.signerOf(releases),
    ]);
    const names = new Map(projects.map(({ id, name }) => [id, name]));
    return releases.map((release) => ({
      id: release.id,
      name: release.name,
      releasedAt: release.createdAt,
      ...sign(release),
      projectId: release.projectId,
      projectName: names.get(release.projectId) ?? "",
      itemCount: counts.get(release.id) ?? 0,
    }));
  }

  /** Everything finished that no release has yet goes into this one. */
  async add(
    release: Omit<Viewer, "role"> & {
      name: string;
      byAssistant?: boolean;
      assistantName?: string | null;
    },
  ): Promise<"added" | "name-taken" | "nothing-new" | "no-project"> {
    const { workspaceId, projectId, userId, name } = release;
    if (!(await this.deps.projects.findById(workspaceId, projectId))) return "no-project";
    const done = await this.doneOf(
      await this.deps.workItems.findByWorkspace(workspaceId, projectId),
    );
    return this.deps.releases.add(
      {
        workspaceId,
        projectId,
        authorUserId: userId,
        name: name.trim(),
        byAssistant: release.byAssistant ?? false,
        assistantName: release.assistantName ?? null,
      },
      done,
    );
  }

  /** The items stay, and count as not released again. */
  async remove(viewer: Viewer, releaseId: string): Promise<"removed" | "not-found" | "not-yours"> {
    const release = (await this.list(viewer))?.releases.find(({ id }) => id === releaseId);
    if (!release) return "not-found";
    if (!release.canRemove) return "not-yours";
    await this.deps.releases.remove(viewer.workspaceId, viewer.projectId, releaseId);
    return "removed";
  }

  private async signerOf(
    releases: readonly Pick<ProjectRelease, "authorUserId">[],
  ): Promise<(release: Omit<ProjectRelease, "itemIds">) => Signed> {
    const people = await resolvePeople(
      this.deps.users,
      releases.map(({ authorUserId }) => authorUserId).filter((id) => id !== null),
    );
    return ({ authorUserId, byAssistant, assistantName }) => ({
      by: (authorUserId && people.get(authorUserId)?.displayName) || null,
      byAssistant,
      assistantName,
    });
  }

  private async doneOf(items: readonly WorkItem[]): Promise<WorkItem[]> {
    const workflowIds = [...new Set(items.map(({ workflowId }) => workflowId))];
    const states = await Promise.all(
      workflowIds.map((id) => this.deps.workflows.findStatesByWorkflow(id)),
    );
    return sortOut(items, new Map(states.flat().map((state) => [state.id, state]))).done;
  }
}
