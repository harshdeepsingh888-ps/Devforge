import { randomUUID } from "node:crypto";

import type {
  CreateProjectInput,
  Project,
  ProjectStatus,
} from "./project.types.js";
import { deriveProjectKey, firstFreeKey } from "./project-key.js";

export interface ProjectRepository {
  create(input: CreateProjectInput): Promise<Project>;
  findAllByWorkspaceId(workspaceId: string): Promise<Project[]>;
  findById(
    workspaceId: string,
    projectId: string,
  ): Promise<Project | null>;
  updateStatus(
    workspaceId: string,
    projectId: string,
    status: ProjectStatus,
  ): Promise<Project | null>;
  /** Its key stays, because it is written in commits and links. */
  rename(
    workspaceId: string,
    projectId: string,
    name: string,
  ): Promise<Project | null>;
  /** Null when there is no such project, or when its description is not `seen` any more. */
  setDescription(
    workspaceId: string,
    projectId: string,
    description: string | null,
    seen: string | null,
  ): Promise<Project | null>;
  /**
   * Reserves the next work item number of a project, or null when the project
   * does not exist. A number is never handed out twice, even to requests that
   * arrive together or after an item was deleted.
   */
  allocateItemNumber(
    workspaceId: string,
    projectId: string,
  ): Promise<number | null>;
  delete(
    workspaceId: string,
    projectId: string,
  ): Promise<boolean>;
}

export class InMemoryProjectRepository
  implements ProjectRepository
{
  private readonly projects = new Map<string, Project>();
  private readonly lastItemNumbers = new Map<string, number>();

  async create(
    input: CreateProjectInput,
  ): Promise<Project> {
    const timestamp = new Date().toISOString();
    const siblings = await this.findAllByWorkspaceId(input.workspaceId);

    const project: Project = {
      id: randomUUID(),
      workspaceId: input.workspaceId,
      name: input.name,
      key: firstFreeKey(
        input.key ?? deriveProjectKey(input.name),
        new Set(siblings.map((sibling) => sibling.key)),
      ),
      description: input.description ?? null,
      status: "ACTIVE",
      createdAt: timestamp,
      updatedAt: timestamp,
    };

    this.projects.set(project.id, project);

    return project;
  }

  async findAllByWorkspaceId(workspaceId: string): Promise<Project[]> {
    const results: Project[] = [];
    for (const project of this.projects.values()) {
      if (project.workspaceId === workspaceId) {
        results.push(project);
      }
    }
    return results;
  }

  async findById(
    workspaceId: string,
    projectId: string,
  ): Promise<Project | null> {
    const project = this.projects.get(projectId);
    if (!project || project.workspaceId !== workspaceId) {
      return null;
    }
    return project;
  }

  async updateStatus(
    workspaceId: string,
    projectId: string,
    status: ProjectStatus,
  ): Promise<Project | null> {
    const project = await this.findById(workspaceId, projectId);

    if (!project) {
      return null;
    }

    const updatedProject: Project = {
      ...project,
      status,
      updatedAt: new Date().toISOString(),
    };

    this.projects.set(projectId, updatedProject);

    return updatedProject;
  }

  async rename(
    workspaceId: string,
    projectId: string,
    name: string,
  ): Promise<Project | null> {
    const project = await this.findById(workspaceId, projectId);
    if (!project) return null;

    const renamed: Project = { ...project, name, updatedAt: new Date().toISOString() };
    this.projects.set(projectId, renamed);
    return renamed;
  }

  async setDescription(
    workspaceId: string,
    projectId: string,
    description: string | null,
    seen: string | null,
  ): Promise<Project | null> {
    // Read and written without a pause between, as the database does it.
    const project = this.projects.get(projectId);
    if (project?.workspaceId !== workspaceId || project.description !== seen) return null;

    const updated: Project = { ...project, description, updatedAt: new Date().toISOString() };
    this.projects.set(projectId, updated);
    return updated;
  }

  async allocateItemNumber(
    workspaceId: string,
    projectId: string,
  ): Promise<number | null> {
    if (!(await this.findById(workspaceId, projectId))) {
      return null;
    }
    const number = (this.lastItemNumbers.get(projectId) ?? 0) + 1;
    this.lastItemNumbers.set(projectId, number);
    return number;
  }

  async delete(
    workspaceId: string,
    projectId: string,
  ): Promise<boolean> {
    const project = await this.findById(workspaceId, projectId);
    if (!project) {
      return false;
    }
    return this.projects.delete(projectId);
  }
}
