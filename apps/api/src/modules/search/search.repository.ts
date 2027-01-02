import type { Prisma, PrismaClient } from "../../generated/prisma/client.js";
import type { AdrStatus } from "../architecture/architecture.types.js";
import type { WorkItemType } from "../work-management/work-management.types.js";

/** How many of each kind are answered. The rest is only said to exist. */
export const SEARCH_LIMIT = 20;
export const SEARCH_TEXT_MIN = 2;
export const SEARCH_TEXT_MAX = 200;
const MAX_WORDS = 8;
const EXCERPT_LENGTH = 220;

interface ItemRef {
  id: string;
  key: string;
  title: string;
  project: { id: string; name: string };
}

export interface SearchResult {
  /** `excerpt` is the part of the text around the first word that was found. */
  items: (ItemRef & { type: WorkItemType; state: string; isIdea: boolean; excerpt: string | null })[];
  comments: { id: string; excerpt: string; by: string; byAssistant: boolean; assistantName: string | null; at: string; item: ItemRef }[];
  /** Where somebody stopped, written down for a whole project. */
  notes: {
    id: string;
    excerpt: string;
    by: string;
    byAssistant: boolean;
    assistantName: string | null;
    at: string;
    project: { id: string; name: string };
  }[];
  commits: { id: string; sha: string; excerpt: string; by: string; at: string; url: string; items: ItemRef[] }[];
  decisions: { id: string; title: string; status: AdrStatus; excerpt: string }[];
  /** The kinds of which more than SEARCH_LIMIT match. */
  more: ("items" | "comments" | "notes" | "commits" | "decisions")[];
}

export interface SearchRepository {
  /** Finds what has every word of the text in it, in any order and any case. */
  search(workspaceId: string, text: string): Promise<SearchResult>;
}

const wordsOf = (text: string): string[] => text.split(/\s+/).filter(Boolean).slice(0, MAX_WORDS);

/** In a LIKE pattern these have a meaning of their own, which nobody means who types them. */
const asTyped = (word: string): string => word.replace(/[\\%_]/g, "\\$&");

/** An excerpt is one line of plain words, so what marks a heading, a box or bold text is left out. */
const withoutMarks = (text: string): string =>
  text
    .replace(/^[ \t]*```.*$/gm, "")
    .replace(/^[ \t]*#{1,6}[ \t]+/gm, "")
    .replace(/^[ \t]*[-*][ \t]+(?:\[[ xX]\][ \t]+)?/gm, "• ")
    .replace(/\*\*(\S(?:[^*\n]*\S)?)\*\*/g, "$1")
    .replace(/`([^`\n]+)`/g, "$1");

export function excerptOf(text: string, words: readonly string[]): string {
  const line = text.replace(/\s+/g, " ").trim();
  if (line.length <= EXCERPT_LENGTH) return line;

  const lower = line.toLowerCase();
  const found = words.map((word) => lower.indexOf(word.toLowerCase())).filter((at) => at >= 0);
  const first = found.length > 0 ? Math.min(...found) : 0;
  const start = Math.max(0, Math.min(first - 60, line.length - EXCERPT_LENGTH));
  const end = start + EXCERPT_LENGTH;
  return `${start > 0 ? "…" : ""}${line.slice(start, end).trim()}${end < line.length ? "…" : ""}`;
}

const ITEM = {
  id: true,
  number: true,
  title: true,
  project: { select: { id: true, name: true, key: true } },
} as const;

const toItemRef = ({
  id,
  number,
  title,
  project,
}: {
  id: string;
  number: number;
  title: string;
  project: { id: string; name: string; key: string };
}): ItemRef => ({
  id,
  key: `${project.key}-${number}`,
  title,
  project: { id: project.id, name: project.name },
});

/**
 * Looks for the letters as they were typed, also inside words, so it works for code
 * and for any language. It reads every text of the workspace, which is fine for
 * thousands of them; many more would need an index.
 */
export class PrismaSearchRepository implements SearchRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async search(workspaceId: string, text: string): Promise<SearchResult> {
    const words = wordsOf(text);
    const has = (word: string) => ({ contains: asTyped(word), mode: "insensitive" }) as const;
    const page = { take: SEARCH_LIMIT + 1 };

    const [, projectKey, number] = /^([a-z0-9]+)-(\d{1,9})$/i.exec(text.trim()) ?? [];
    const inTitle: Prisma.WorkItemWhereInput = {
      OR: [
        { AND: words.map((word) => ({ title: has(word) })) },
        ...(projectKey && number
          ? [
              { number: Number(number), project: { key: projectKey.toUpperCase() } },
              // The key it had before it moved to another project.
              {
                formerKeys: {
                  some: {
                    number: Number(number),
                    project: { workspaceId, key: projectKey.toUpperCase() },
                  },
                },
              },
            ]
          : []),
      ],
    };
    const itemFields = {
      ...ITEM,
      type: true,
      description: true,
      ideaSince: true,
      workflowState: { select: { name: true } },
    } as const;
    const isSha = /^[0-9a-f]{7,40}$/i.test(text.trim());

    const [titled, described, comments, notes, commits, decisions] = await Promise.all([
      this.prisma.workItem.findMany({
        where: { workspaceId, ...inTitle },
        orderBy: { updatedAt: "desc" },
        ...page,
        select: itemFields,
      }),
      this.prisma.workItem.findMany({
        where: {
          workspaceId,
          AND: words.map((word) => ({ OR: [{ title: has(word) }, { description: has(word) }] })),
          NOT: inTitle,
        },
        orderBy: { updatedAt: "desc" },
        ...page,
        select: itemFields,
      }),
      this.prisma.comment.findMany({
        where: { workspaceId, AND: words.map((word) => ({ content: has(word) })) },
        orderBy: { createdAt: "desc" },
        ...page,
        select: {
          id: true,
          content: true,
          byAssistant: true,
          assistantName: true,
          createdAt: true,
          author: { select: { displayName: true } },
          workItem: { select: ITEM },
        },
      }),
      this.prisma.projectNote.findMany({
        where: { workspaceId, AND: words.map((word) => ({ content: has(word) })) },
        orderBy: { createdAt: "desc" },
        ...page,
        select: {
          id: true,
          content: true,
          byAssistant: true,
          assistantName: true,
          createdAt: true,
          author: { select: { displayName: true } },
          project: { select: { id: true, name: true } },
        },
      }),
      this.prisma.commit.findMany({
        where: {
          workspaceId,
          OR: [
            { AND: words.map((word) => ({ message: has(word) })) },
            ...(isSha ? [{ externalId: { startsWith: text.trim().toLowerCase() } }] : []),
          ],
        },
        orderBy: { committedAt: "desc" },
        ...page,
        // Never the author's address, which is nobody else's business.
        select: {
          id: true,
          externalId: true,
          message: true,
          authorName: true,
          committedAt: true,
          url: true,
          workItemLinks: { where: { workspaceId }, select: { workItem: { select: ITEM } } },
        },
      }),
      this.prisma.architectureDecision.findMany({
        where: {
          workspaceId,
          AND: words.map((word) => ({
            OR: [
              { title: has(word) },
              { context: has(word) },
              { decision: has(word) },
              { consequences: has(word) },
            ],
          })),
        },
        orderBy: { updatedAt: "desc" },
        ...page,
        select: {
          id: true,
          title: true,
          status: true,
          context: true,
          decision: true,
          consequences: true,
        },
      }),
    ]);

    const more: SearchResult["more"] = [];
    const firstOf = <T>(kind: SearchResult["more"][number], found: readonly T[]): T[] => {
      if (found.length > SEARCH_LIMIT) more.push(kind);
      return found.slice(0, SEARCH_LIMIT);
    };
    const holds = (candidate: string): boolean =>
      words.some((word) => candidate.toLowerCase().includes(word.toLowerCase()));

    return {
      items: firstOf("items", [...titled, ...described]).map((item) => ({
        ...toItemRef(item),
        type: item.type,
        state: item.workflowState.name,
        isIdea: item.ideaSince !== null,
        excerpt:
          item.description && holds(item.description)
            ? excerptOf(withoutMarks(item.description), words)
            : null,
      })),
      comments: firstOf("comments", comments).map((comment) => ({
        id: comment.id,
        excerpt: excerptOf(withoutMarks(comment.content), words),
        by: comment.author.displayName,
        byAssistant: comment.byAssistant,
        assistantName: comment.assistantName,
        at: comment.createdAt.toISOString(),
        item: toItemRef(comment.workItem),
      })),
      notes: firstOf("notes", notes).map((note) => ({
        id: note.id,
        excerpt: excerptOf(withoutMarks(note.content), words),
        by: note.author.displayName,
        byAssistant: note.byAssistant,
        assistantName: note.assistantName,
        at: note.createdAt.toISOString(),
        project: note.project,
      })),
      commits: firstOf("commits", commits).map((commit) => ({
        id: commit.id,
        sha: commit.externalId,
        excerpt: excerptOf(commit.message, words),
        by: commit.authorName,
        at: commit.committedAt.toISOString(),
        url: commit.url,
        items: commit.workItemLinks.map(({ workItem }) => toItemRef(workItem)),
      })),
      decisions: firstOf("decisions", decisions).map((decision) => ({
        id: decision.id,
        title: decision.title,
        status: decision.status,
        excerpt: excerptOf(
          withoutMarks(
            [decision.decision, decision.context, decision.consequences].find(holds) ??
              decision.decision,
          ),
          words,
        ),
      })),
      more,
    };
  }
}
