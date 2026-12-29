import type { ProjectRepository } from "../../projects/project.repository.js";
import type { WorkItemRepository } from "../../work-management/repositories/work-item.repository.js";
import type { WorkspaceRepository } from "../../workspaces/workspace.repository.js";
import {
  hasMinimumRole,
  type WorkspaceRole,
} from "../../workspaces/workspace.types.js";
import {
  AdrNotFoundError,
  ArchitectureDecisionImmutableError,
  ArchitectureDecisionStatusError,
  ArchitectureError,
  ArchitectureLinkNotFoundError,
  ArchitecturePermissionDeniedError,
  ArchitectureProjectMismatchError,
  ArchitectureTenantMismatchError,
  DuplicateArchitectureLinkError,
  SpecNotFoundError,
  TechnicalSpecificationImmutableError,
} from "../architecture.errors.js";
import { DECISION_LIST_LIMIT } from "../architecture.types.js";
import type {
  AdrSpecLink,
  AdrStatus,
  AdrWorkItemLink,
  ArchitectureDecision,
  CreateAdrInput,
  CreateSpecInput,
  DecisionDetails,
  SpecStatus,
  SpecWorkItemLink,
  TechnicalSpecification,
  UpdateAdrInput,
  UpdateSpecInput,
} from "../architecture.types.js";
import type { ArchitectureDecisionRepository } from "../repositories/architecture.repository.js";
import type { ArchitectureLinkRepository } from "../repositories/architecture-link.repository.js";
import type { TechnicalSpecificationRepository } from "../repositories/spec.repository.js";

/**
 * A decision moves one way: it is proposed, then accepted or rejected, and an
 * accepted one can go out of use. Going back would let someone rewrite what was
 * agreed; a change of mind is a new decision.
 */
const STATUS_BEFORE: Partial<Record<AdrStatus, AdrStatus>> = {
  ACCEPTED: "PROPOSED",
  REJECTED: "PROPOSED",
  DEPRECATED: "ACCEPTED",
};

const trimmed = <T extends UpdateAdrInput>(input: T): T => ({
  ...input,
  ...(input.title !== undefined && { title: input.title.trim() }),
  ...(input.context !== undefined && { context: input.context.trim() }),
  ...(input.decision !== undefined && { decision: input.decision.trim() }),
  ...(input.consequences !== undefined && { consequences: input.consequences.trim() }),
});

export class ArchitectureService {
  constructor(
    private readonly adrRepository: ArchitectureDecisionRepository,
    private readonly specRepository: TechnicalSpecificationRepository,
    private readonly linkRepository: ArchitectureLinkRepository,
    private readonly workspaceRepository: WorkspaceRepository,
    private readonly projectRepository: ProjectRepository,
    private readonly workItemRepository?: WorkItemRepository,
  ) {}

  private async verifyUserRole(
    workspaceId: string,
    userId: string,
    requiredRole: WorkspaceRole,
  ): Promise<void> {
    const membership = await this.workspaceRepository.findMembership(
      workspaceId,
      userId,
    );
    if (!membership || !hasMinimumRole(membership.role, requiredRole)) {
      throw new ArchitecturePermissionDeniedError(
        `Action requires minimum '${requiredRole}' workspace role.`,
      );
    }
  }

  // --------------------------------------------------------------------------
  // ADR LIFECYCLE
  // --------------------------------------------------------------------------

  async createAdr(input: CreateAdrInput): Promise<ArchitectureDecision> {
    await this.verifyUserRole(input.workspaceId, input.actorUserId, "DEVELOPER");

    if (input.projectId) {
      const project = await this.projectRepository.findById(
        input.workspaceId,
        input.projectId,
      );
      if (!project) {
        throw new ArchitectureProjectMismatchError(
          "Project does not exist within the specified workspace tenant.",
        );
      }
    }

    return this.adrRepository.create(trimmed(input));
  }

  /** Newest first. */
  async listAdrs(workspaceId: string): Promise<ArchitectureDecision[]> {
    return this.adrRepository.findByWorkspace(
      workspaceId,
      undefined,
      DECISION_LIST_LIMIT,
    );
  }

  async getAdr(
    workspaceId: string,
    adrId: string,
  ): Promise<DecisionDetails> {
    const adr = await this.adrRepository.findById(workspaceId, adrId);
    if (!adr) throw new AdrNotFoundError();

    const links = await this.linkRepository.findWorkItemsByAdr(workspaceId, adrId);
    const items = await Promise.all(
      links.map((link) =>
        this.workItemRepository?.findById(workspaceId, link.workItemId),
      ),
    );

    return {
      ...adr,
      workItems: items.flatMap((item) =>
        item ? [{ id: item.id, projectId: item.projectId, title: item.title }] : [],
      ),
    };
  }

  async updateAdr(
    workspaceId: string,
    adrId: string,
    actorUserId: string,
    updates: UpdateAdrInput,
  ): Promise<ArchitectureDecision> {
    await this.verifyUserRole(workspaceId, actorUserId, "DEVELOPER");

    const adr = await this.adrRepository.findById(workspaceId, adrId);
    if (!adr) {
      throw new AdrNotFoundError();
    }

    const updated =
      adr.status === "PROPOSED" &&
      (await this.adrRepository.update(
        workspaceId,
        adrId,
        trimmed(updates),
        "PROPOSED",
      ));
    if (!updated) throw new ArchitectureDecisionImmutableError();
    return updated;
  }

  async updateAdrStatus(
    workspaceId: string,
    adrId: string,
    actorUserId: string,
    targetStatus: AdrStatus,
  ): Promise<ArchitectureDecision> {
    const adr = await this.adrRepository.findById(workspaceId, adrId);
    if (!adr) {
      throw new AdrNotFoundError();
    }

    if (targetStatus === "ACCEPTED" || targetStatus === "REJECTED") {
      await this.verifyUserRole(workspaceId, actorUserId, "ADMIN");
    } else {
      await this.verifyUserRole(workspaceId, actorUserId, "DEVELOPER");
    }

    const before = STATUS_BEFORE[targetStatus];
    if (!before || adr.status !== before) {
      throw new ArchitectureDecisionStatusError(adr.status, targetStatus);
    }

    const updated = await this.adrRepository.updateStatus(
      workspaceId,
      adrId,
      targetStatus,
      before,
    );
    if (!updated) {
      // Someone else moved it between the two steps.
      const now = await this.adrRepository.findById(workspaceId, adrId);
      if (!now) throw new AdrNotFoundError();
      throw new ArchitectureDecisionStatusError(now.status, targetStatus);
    }
    return updated;
  }

  async acceptAdr(
    workspaceId: string,
    adrId: string,
    actorUserId: string,
  ): Promise<ArchitectureDecision> {
    return this.updateAdrStatus(workspaceId, adrId, actorUserId, "ACCEPTED");
  }

  async rejectAdr(
    workspaceId: string,
    adrId: string,
    actorUserId: string,
  ): Promise<ArchitectureDecision> {
    return this.updateAdrStatus(workspaceId, adrId, actorUserId, "REJECTED");
  }

  async deprecateAdr(
    workspaceId: string,
    adrId: string,
    actorUserId: string,
  ): Promise<ArchitectureDecision> {
    return this.updateAdrStatus(workspaceId, adrId, actorUserId, "DEPRECATED");
  }

  // --------------------------------------------------------------------------
  // TECHNICAL SPECIFICATION LIFECYCLE
  // --------------------------------------------------------------------------

  async createSpec(input: CreateSpecInput): Promise<TechnicalSpecification> {
    await this.verifyUserRole(input.workspaceId, input.actorUserId, "DEVELOPER");

    const project = await this.projectRepository.findById(
      input.workspaceId,
      input.projectId,
    );
    if (!project) {
      throw new ArchitectureProjectMismatchError(
        "Project does not exist within the specified workspace tenant.",
      );
    }

    return this.specRepository.create(input);
  }

  async getSpec(
    workspaceId: string,
    specId: string,
  ): Promise<TechnicalSpecification> {
    const spec = await this.specRepository.findById(workspaceId, specId);
    if (!spec) throw new SpecNotFoundError();
    return spec;
  }

  async updateSpec(
    workspaceId: string,
    specId: string,
    actorUserId: string,
    updates: UpdateSpecInput,
  ): Promise<TechnicalSpecification> {
    await this.verifyUserRole(workspaceId, actorUserId, "DEVELOPER");

    const spec = await this.specRepository.findById(workspaceId, specId);
    if (!spec) {
      throw new SpecNotFoundError();
    }

    if (spec.status === "APPROVED") {
      throw new TechnicalSpecificationImmutableError();
    }

    const updated = await this.specRepository.update(
      workspaceId,
      specId,
      updates,
    );
    if (!updated) throw new SpecNotFoundError();
    return updated;
  }

  async updateSpecStatus(
    workspaceId: string,
    specId: string,
    actorUserId: string,
    targetStatus: SpecStatus,
  ): Promise<TechnicalSpecification> {
    const spec = await this.specRepository.findById(workspaceId, specId);
    if (!spec) {
      throw new SpecNotFoundError();
    }

    if (targetStatus === "APPROVED") {
      await this.verifyUserRole(workspaceId, actorUserId, "ADMIN");
    } else {
      await this.verifyUserRole(workspaceId, actorUserId, "DEVELOPER");
    }

    const updated = await this.specRepository.updateStatus(
      workspaceId,
      specId,
      targetStatus,
    );
    if (!updated) throw new SpecNotFoundError();
    return updated;
  }

  async approveSpec(
    workspaceId: string,
    specId: string,
    actorUserId: string,
  ): Promise<TechnicalSpecification> {
    return this.updateSpecStatus(workspaceId, specId, actorUserId, "APPROVED");
  }

  async archiveSpec(
    workspaceId: string,
    specId: string,
    actorUserId: string,
  ): Promise<TechnicalSpecification> {
    return this.updateSpecStatus(workspaceId, specId, actorUserId, "ARCHIVED");
  }

  // --------------------------------------------------------------------------
  // LINKING ENGINE
  // --------------------------------------------------------------------------

  async linkAdrToSpec(
    workspaceId: string,
    adrId: string,
    specId: string,
    actorUserId: string,
  ): Promise<AdrSpecLink> {
    await this.verifyUserRole(workspaceId, actorUserId, "DEVELOPER");

    const adr = await this.adrRepository.findById(workspaceId, adrId);
    if (!adr) throw new AdrNotFoundError();

    const spec = await this.specRepository.findById(workspaceId, specId);
    if (!spec) throw new SpecNotFoundError();

    if (adr.workspaceId !== workspaceId || spec.workspaceId !== workspaceId) {
      throw new ArchitectureTenantMismatchError();
    }

    if (adr.projectId !== null && adr.projectId !== spec.projectId) {
      throw new ArchitectureProjectMismatchError(
        "Cannot link project-scoped ADR to a Spec belonging to a different project.",
      );
    }

    const existing = await this.linkRepository.findAdrSpecLink(
      workspaceId,
      adrId,
      specId,
    );
    if (existing) {
      throw new DuplicateArchitectureLinkError();
    }

    return this.linkRepository.createAdrSpecLink({ workspaceId, adrId, specId });
  }

  async linkSpecToWorkItem(
    workspaceId: string,
    specId: string,
    workItemId: string,
    actorUserId: string,
  ): Promise<SpecWorkItemLink> {
    await this.verifyUserRole(workspaceId, actorUserId, "DEVELOPER");

    const spec = await this.specRepository.findById(workspaceId, specId);
    if (!spec) throw new SpecNotFoundError();

    if (!this.workItemRepository) {
      throw new ArchitectureError("WorkItemRepository is required for WorkItem linking.");
    }

    const workItem = await this.workItemRepository.findById(workspaceId, workItemId);
    if (!workItem) {
      throw new ArchitectureTenantMismatchError("WorkItem not found within the specified workspace tenant.");
    }

    if (spec.workspaceId !== workspaceId || workItem.workspaceId !== workspaceId) {
      throw new ArchitectureTenantMismatchError();
    }

    if (spec.projectId !== workItem.projectId) {
      throw new ArchitectureProjectMismatchError(
        "Cannot link Spec to a WorkItem belonging to a different project.",
      );
    }

    const existing = await this.linkRepository.findSpecWorkItemLink(
      workspaceId,
      specId,
      workItemId,
    );
    if (existing) {
      throw new DuplicateArchitectureLinkError();
    }

    return this.linkRepository.createSpecWorkItemLink({
      workspaceId,
      specId,
      workItemId,
    });
  }

  async linkAdrToWorkItem(
    workspaceId: string,
    adrId: string,
    workItemId: string,
    actorUserId: string,
  ): Promise<AdrWorkItemLink> {
    await this.verifyUserRole(workspaceId, actorUserId, "DEVELOPER");

    const adr = await this.adrRepository.findById(workspaceId, adrId);
    if (!adr) throw new AdrNotFoundError();

    if (!this.workItemRepository) {
      throw new ArchitectureError("WorkItemRepository is required for WorkItem linking.");
    }

    const workItem = await this.workItemRepository.findById(workspaceId, workItemId);
    if (!workItem) {
      throw new ArchitectureTenantMismatchError("WorkItem not found within the specified workspace tenant.");
    }

    if (adr.workspaceId !== workspaceId || workItem.workspaceId !== workspaceId) {
      throw new ArchitectureTenantMismatchError();
    }

    if (adr.projectId !== null && adr.projectId !== workItem.projectId) {
      throw new ArchitectureProjectMismatchError(
        "Cannot link project-scoped ADR to a WorkItem belonging to a different project.",
      );
    }

    const existing = await this.linkRepository.findAdrWorkItemLink(
      workspaceId,
      adrId,
      workItemId,
    );
    if (existing) {
      throw new DuplicateArchitectureLinkError();
    }

    return this.linkRepository.createAdrWorkItemLink({
      workspaceId,
      adrId,
      workItemId,
    });
  }

  async unlinkAdrFromWorkItem(
    workspaceId: string,
    adrId: string,
    workItemId: string,
    actorUserId: string,
  ): Promise<void> {
    await this.verifyUserRole(workspaceId, actorUserId, "DEVELOPER");

    const removed = await this.linkRepository.deleteAdrWorkItemLink(
      workspaceId,
      adrId,
      workItemId,
    );
    if (!removed) throw new ArchitectureLinkNotFoundError();
  }
}
