import { versionOfDescription } from "../work-management/description-version.js";
import type { ProjectRepository } from "./project.repository.js";
import type { Project } from "./project.types.js";

export const PROJECT_DESCRIPTION_LIMIT = 5_000;

/** What a project is about, with what stands for exactly this text. */
export interface ProjectAbout {
  text: string;
  version: string;
}

export const aboutOf = ({ description }: Pick<Project, "description">): ProjectAbout => ({
  text: description ?? "",
  version: versionOfDescription(description),
});

/**
 * Replaces the whole text, but never one the writer has not seen: `isSaved` is then
 * false, and `about` what is there now. Null when there is no such project.
 */
export async function describeProject(
  projects: Pick<ProjectRepository, "findById" | "setDescription">,
  { workspaceId, projectId, text, seenVersion }: {
    workspaceId: string;
    projectId: string;
    text: string;
    seenVersion: string;
  },
): Promise<{ isSaved: boolean; about: ProjectAbout } | null> {
  const project = await projects.findById(workspaceId, projectId);
  if (!project) return null;
  if (aboutOf(project).version !== seenVersion) return { isSaved: false, about: aboutOf(project) };

  const updated = await projects.setDescription(
    workspaceId,
    projectId,
    text.trim() || null,
    project.description,
  );
  if (updated) return { isSaved: true, about: aboutOf(updated) };
  // Somebody was faster, between the read and the write.
  const current = await projects.findById(workspaceId, projectId);
  return current && { isSaved: false, about: aboutOf(current) };
}
