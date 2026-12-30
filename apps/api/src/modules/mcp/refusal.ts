import * as architectureErrors from "../architecture/architecture.errors.js";
import * as workErrors from "../work-management/work-management.errors.js";
import * as workspaceErrors from "../workspaces/workspace.errors.js";

/** Something the assistant can put right itself; the message says how. */
export class Refusal extends Error {}

const EXPECTED = [Refusal, architectureErrors, workErrors, workspaceErrors].flatMap(
  (source) => (typeof source === "function" ? [source] : Object.values(source)),
) as (abstract new (...args: never[]) => Error)[];

/** The text to show for an expected refusal, or null for a fault of ours. */
export const refusalText = (error: unknown): string | null =>
  EXPECTED.some((type) => error instanceof type) ? (error as Error).message : null;
