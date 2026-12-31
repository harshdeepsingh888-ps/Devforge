import type {
  ArchitectureDecision,
  CreateAdrInput,
  UpdateAdrInput,
  AdrStatus,
} from "../architecture.types.js";

export interface ArchitectureDecisionRepository {
  create(input: CreateAdrInput): Promise<ArchitectureDecision>;

  findById(
    workspaceId: string,
    adrId: string,
  ): Promise<ArchitectureDecision | null>;

  /** Newest first. */
  findByWorkspace(
    workspaceId: string,
    projectId?: string | null,
    limit?: number,
  ): Promise<ArchitectureDecision[]>;

  /** Newest first. */
  findByStatus(
    workspaceId: string,
    status: AdrStatus,
    limit: number,
  ): Promise<ArchitectureDecision[]>;

  update(
    workspaceId: string,
    adrId: string,
    updates: UpdateAdrInput,
    /** Only while it still has this status; otherwise nothing changes. */
    whileStatus?: AdrStatus,
  ): Promise<ArchitectureDecision | null>;

  updateStatus(
    workspaceId: string,
    adrId: string,
    status: AdrStatus,
    /** Only while it still has this status; otherwise nothing changes. */
    whileStatus?: AdrStatus,
  ): Promise<ArchitectureDecision | null>;

  delete(workspaceId: string, adrId: string): Promise<boolean>;
}
