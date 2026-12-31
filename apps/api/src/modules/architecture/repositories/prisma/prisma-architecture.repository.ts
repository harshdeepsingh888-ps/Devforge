import type { PrismaClient } from "../../../../generated/prisma/client.js";
import type {
  AdrStatus,
  ArchitectureDecision,
  CreateAdrInput,
  UpdateAdrInput,
} from "../../architecture.types.js";
import type { ArchitectureDecisionRepository } from "../architecture.repository.js";

export class PrismaArchitectureDecisionRepository
  implements ArchitectureDecisionRepository
{
  constructor(private readonly prisma: PrismaClient) {}

  async create(input: CreateAdrInput): Promise<ArchitectureDecision> {
    const created = await this.prisma.architectureDecision.create({
      data: {
        workspaceId: input.workspaceId,
        projectId: input.projectId ?? null,
        title: input.title,
        status: "PROPOSED",
        context: input.context,
        decision: input.decision,
        consequences: input.consequences,
        createdByUserId: input.actorUserId,
        byAssistant: input.byAssistant ?? false,
        assistantName: input.assistantName ?? null,
      },
    });

    return this.mapToDomain(created);
  }

  async findById(
    workspaceId: string,
    adrId: string,
  ): Promise<ArchitectureDecision | null> {
    const found = await this.prisma.architectureDecision.findFirst({
      where: {
        id: adrId,
        workspaceId,
      },
    });

    return found ? this.mapToDomain(found) : null;
  }

  async findByStatus(
    workspaceId: string,
    status: AdrStatus,
    limit: number,
  ): Promise<ArchitectureDecision[]> {
    const records = await this.prisma.architectureDecision.findMany({
      where: { workspaceId, status },
      orderBy: { createdAt: "desc" },
      take: limit,
    });
    return records.map((record) => this.mapToDomain(record));
  }

  async findByWorkspace(
    workspaceId: string,
    projectId?: string | null,
    limit?: number,
  ): Promise<ArchitectureDecision[]> {
    const where: any = { workspaceId };
    if (projectId !== undefined) {
      where.projectId = projectId;
    }

    const records = await this.prisma.architectureDecision.findMany({
      where,
      orderBy: { createdAt: "desc" },
      ...(limit !== undefined && { take: limit }),
    });

    return records.map((r) => this.mapToDomain(r));
  }

  async update(
    workspaceId: string,
    adrId: string,
    updates: UpdateAdrInput,
    whileStatus?: AdrStatus,
  ): Promise<ArchitectureDecision | null> {
    // The status is part of the condition, so an edit and an acceptance at the
    // same moment cannot both win.
    const { count } = await this.prisma.architectureDecision.updateMany({
      where: { id: adrId, workspaceId, ...(whileStatus && { status: whileStatus }) },
      data: {
        ...(updates.title !== undefined && { title: updates.title }),
        ...(updates.context !== undefined && { context: updates.context }),
        ...(updates.decision !== undefined && { decision: updates.decision }),
        ...(updates.consequences !== undefined && {
          consequences: updates.consequences,
        }),
      },
    });

    return count === 0 ? null : this.findById(workspaceId, adrId);
  }

  async updateStatus(
    workspaceId: string,
    adrId: string,
    status: AdrStatus,
    whileStatus?: AdrStatus,
  ): Promise<ArchitectureDecision | null> {
    const { count } = await this.prisma.architectureDecision.updateMany({
      where: { id: adrId, workspaceId, ...(whileStatus && { status: whileStatus }) },
      data: { status },
    });

    return count === 0 ? null : this.findById(workspaceId, adrId);
  }

  async delete(workspaceId: string, adrId: string): Promise<boolean> {
    const existing = await this.findById(workspaceId, adrId);
    if (!existing) {
      return false;
    }

    await this.prisma.architectureDecision.delete({
      where: { id: adrId },
    });

    return true;
  }

  private mapToDomain(raw: any): ArchitectureDecision {
    return {
      id: raw.id,
      workspaceId: raw.workspaceId,
      projectId: raw.projectId,
      title: raw.title,
      status: raw.status as AdrStatus,
      context: raw.context,
      decision: raw.decision,
      consequences: raw.consequences,
      createdByUserId: raw.createdByUserId,
      byAssistant: raw.byAssistant,
      assistantName: raw.assistantName,
      createdAt: raw.createdAt.toISOString(),
      updatedAt: raw.updatedAt.toISOString(),
    };
  }
}
