import type { ProjectRepository } from "../projects/project.repository.js";
import type { UserRepository } from "../auth/repositories/user.repository.js";
import type { WorkItemRepository } from "../work-management/repositories/work-item.repository.js";
import type { WorkflowRepository } from "../work-management/repositories/workflow.repository.js";
import { resolvePeople } from "../work-management/work-management.people.js";
import type { WorkItem } from "../work-management/work-management.types.js";
import { hasMinimumRole, type WorkspaceRole } from "../workspaces/workspace.types.js";
import { notReleased, type ProjectReleaseRepository } from "./project-release.repository.js";
import { sortOut } from "./project-standing.service.js";

export const RELEASE_NAME_LIMIT = 50;

interface ReleasedItem {
  id: string;
  key: string;
  title: string;
}

/** What went out with which version, and what is finished but did not go out yet. */
export interface ProjectReleases {
  unreleased: ReleasedItem[];
  /** Newest first. */
  releases: {
    id: string;
    name: string;
    releasedAt: string;
    by: string | null;
    /** Whoever made it, or an admin. */
    canRemove: boolean;
    items: ReleasedItem[];
  }[];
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
      projects: Pick<ProjectRepository, "findById">;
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
    const [done, people] = await Promise.all([
      this.doneOf(items),
      resolvePeople(
        this.deps.users,
        releases.map(({ authorUserId }) => authorUserId).filter((id) => id !== null),
      ),
    ]);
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
          by: (release.authorUserId && people.get(release.authorUserId)?.displayName) || null,
          canRemove: hasMinimumRole(role, "ADMIN") || release.authorUserId === userId,
          items: describe(items.filter(({ id }) => inside.has(id))),
        };
      }),
    };
  }

  /** Everything finished that no release has yet goes into this one. */
  async add(
    release: Omit<Viewer, "role"> & { name: string },
  ): Promise<"added" | "name-taken" | "nothing-new" | "no-project"> {
    const { workspaceId, projectId, userId, name } = release;
    if (!(await this.deps.projects.findById(workspaceId, projectId))) return "no-project";
    const done = await this.doneOf(
      await this.deps.workItems.findByWorkspace(workspaceId, projectId),
    );
    return this.deps.releases.add(
      { workspaceId, projectId, authorUserId: userId, name: name.trim() },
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

  private async doneOf(items: readonly WorkItem[]): Promise<WorkItem[]> {
    const workflowIds = [...new Set(items.map(({ workflowId }) => workflowId))];
    const states = await Promise.all(
      workflowIds.map((id) => this.deps.workflows.findStatesByWorkflow(id)),
    );
    return sortOut(items, new Map(states.flat().map((state) => [state.id, state]))).done;
  }
}
