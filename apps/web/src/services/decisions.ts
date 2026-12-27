/* What a person may do with a decision, and how decisions are listed. No React. */

import type { DecisionStatus, Workspace, WorkspaceRole } from "../types/api.types.ts";

export interface DecisionRights {
  edit: boolean;
  /** Accept or reject. */
  decide: boolean;
  /** Mark an accepted decision as no longer used. */
  retire: boolean;
  /** Say which work it explains. The only thing that stays open afterwards. */
  link: boolean;
}

const RANK: Record<WorkspaceRole, number> = { VIEWER: 0, DEVELOPER: 1, ADMIN: 2, OWNER: 3 };

export const canPropose = (role: WorkspaceRole | undefined): boolean =>
  role !== undefined && RANK[role] >= RANK.DEVELOPER;

/** The server decides; this only keeps buttons that would be refused away. */
export function decisionRights(
  role: WorkspaceRole | undefined,
  status: DecisionStatus,
): DecisionRights {
  const writes = canPropose(role);
  return {
    edit: writes && status === "PROPOSED",
    decide: writes && role !== "DEVELOPER" && status === "PROPOSED",
    retire: writes && status === "ACCEPTED",
    link: writes,
  };
}

const GROUPS: readonly { status: DecisionStatus; title: string }[] = [
  { status: "PROPOSED", title: "Waiting for an answer" },
  { status: "ACCEPTED", title: "In use" },
  { status: "REJECTED", title: "Rejected" },
  { status: "DEPRECATED", title: "No longer used" },
];

/** The ones that need someone first. Groups with nothing in them are left out. */
export function groupDecisions<T extends { status: DecisionStatus }>(
  decisions: readonly T[],
): { status: DecisionStatus; title: string; decisions: T[] }[] {
  return GROUPS.map((group) => ({
    ...group,
    decisions: decisions.filter(({ status }) => status === group.status),
  })).filter((group) => group.decisions.length > 0);
}

export interface DecisionText {
  title: string;
  context: string;
  decision: string;
  consequences: string;
}

export const isComplete = (text: DecisionText): boolean =>
  [text.title, text.context, text.decision, text.consequences].every((part) => part.trim());

/** Names the person too: the next one to sign in here must not see it. */
export const draftKey = (workspace: Workspace, decisionId: string): string =>
  `devforge_decision_${workspace.membership?.userId}_${workspace.id}_${decisionId}`;

export interface DecisionDraft extends DecisionText {
  projectId: string;
  /** The decision's `updatedAt` when the draft was begun; empty for a new one. */
  basedOn: string;
}

/** A draft kept in this tab, or null when there is none or it is unreadable. */
export function readDraft(stored: string | null): DecisionDraft | null {
  try {
    const draft: unknown = JSON.parse(stored ?? "null");
    if (typeof draft !== "object" || draft === null) return null;
    const part = (key: string): string => {
      const value = (draft as Record<string, unknown>)[key];
      return typeof value === "string" ? value : "";
    };
    return {
      title: part("title"),
      context: part("context"),
      decision: part("decision"),
      consequences: part("consequences"),
      projectId: part("projectId"),
      basedOn: part("basedOn"),
    };
  } catch {
    return null;
  }
}

export const formatDate = (iso: string): string =>
  new Date(iso).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
