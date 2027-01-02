import React, { useState } from "react";

import { api } from "../../api/api";
import { RouteLink } from "../../context/NavigateContext";
import { usePeople } from "../../context/PeopleContext";
import { useLoad } from "../../hooks/useLoad";
import { useTitle } from "../../hooks/useTitle";
import { ApiError } from "../../services/api-client";
import { decisionRights, draftKey, formatDate } from "../../services/decisions";
import { signature } from "../../services/standing";
import { decisionLabel } from "../../services/thread-labels";
import type { Decision, DecisionMove, Project, Workspace } from "../../types/api.types";
import { Dialog } from "../ui/Dialog";
import { FormattedText } from "../ui/FormattedText";
import {
  ALERT,
  BUTTON_DANGER,
  BUTTON_PRIMARY,
  BUTTON_QUIET,
  BUTTON_SECONDARY,
} from "../ui/controls";
import { DecisionForm, QUESTIONS } from "./DecisionForm";
import { DecisionWork } from "./DecisionWork";

const MOVES: Record<DecisionMove, { title: string; text: string; button: string; look: string }> = {
  accept: {
    title: "Accept this decision?",
    text: "It is then in use, and its text is locked. A change of mind is a new decision.",
    button: "Accept",
    look: BUTTON_PRIMARY,
  },
  reject: {
    title: "Reject this decision?",
    text: "It stays on record as rejected, and its text is locked.",
    button: "Reject",
    look: BUTTON_DANGER,
  },
  deprecate: {
    title: "Mark as no longer used?",
    text: "It stays on record. It cannot be put back in use; write a new decision for that.",
    button: "Mark as no longer used",
    look: BUTTON_PRIMARY,
  },
};

const TONE = { good: "text-cool", bad: "text-danger", quiet: "text-ink-secondary" } as const;

export const DecisionView: React.FC<{
  workspace: Workspace;
  projects: Project[];
  decisionId: string;
}> = ({ workspace, projects, decisionId }) => {
  const { data, error, reload, setData } = useLoad(`${workspace.id} ${decisionId}`, () =>
    api.getDecision(workspace.id, decisionId),
  );
  useTitle(data?.title ?? "Decisions");
  const isMissing = error instanceof ApiError && error.statusCode === 404;

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-12 md:px-6">
      <div className="max-w-[720px]">
        <p className="flex min-h-14 items-center">
          <RouteLink
            to={{ kind: "decisions", workspaceId: workspace.id }}
            className="text-ink-secondary underline decoration-line-strong underline-offset-4 hover:text-ink"
          >
            All decisions
          </RouteLink>
        </p>
        {isMissing ? (
          <div role="alert">
            <h1 className="font-display text-2xl">This decision is not here</h1>
            <p className="mt-3 text-ink-secondary">
              It may have been removed, or the address is wrong.
            </p>
          </div>
        ) : error ? (
          <div role="alert">
            <p className="mb-4 text-ink-secondary">The decision could not be loaded.</p>
            <button type="button" onClick={reload} className={BUTTON_SECONDARY}>
              Try again
            </button>
          </div>
        ) : data ? (
          <Loaded
            workspace={workspace}
            projects={projects}
            decision={data}
            onChanged={setData}
            onStale={reload}
          />
        ) : (
          <p role="status" className="text-ink-muted">
            Loading the decision…
          </p>
        )}
      </div>
    </div>
  );
};

const Loaded: React.FC<{
  workspace: Workspace;
  projects: Project[];
  decision: Decision;
  onChanged: (decision: Decision) => void;
  /** The server refused: what is on screen is out of date. */
  onStale: () => void;
}> = ({ workspace, projects, decision, onChanged, onStale }) => {
  const { membersById } = usePeople();
  const [isEditing, setIsEditing] = useState(false);
  const [move, setMove] = useState<DecisionMove | null>(null);
  const [isMoving, setIsMoving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const role = workspace.membership?.role;
  const rights = decisionRights(role, decision.status);
  const status = decisionLabel(decision.status);
  const name = membersById.get(decision.createdByUserId)?.user.displayName;
  const author = name && signature({ ...decision, by: name });
  const project = projects.find(({ id }) => id === decision.projectId);

  const make = async (chosen: DecisionMove): Promise<void> => {
    setIsMoving(true);
    setError(null);
    try {
      const moved = await api.moveDecision(workspace.id, decision.id, chosen);
      onChanged({ ...decision, ...moved });
    } catch (err) {
      setError(err instanceof Error ? err.message : "That did not work. Try again.");
      onStale();
    } finally {
      setIsMoving(false);
      setMove(null);
    }
  };

  if (isEditing && rights.edit) {
    return (
      <>
        <h1 className="mb-6 font-display text-2xl">Edit the proposal</h1>
        <DecisionForm
          draftKey={draftKey(workspace, decision.id)}
          initial={decision}
          submitLabel="Save"
          onSubmit={async (text) => {
            try {
              const saved = await api.updateDecision(workspace.id, decision.id, text);
              onChanged({ ...decision, ...saved });
              setIsEditing(false);
            } catch (err) {
              // Decided meanwhile: the text here is final, so show that instead.
              if (err instanceof ApiError && err.statusCode === 409) {
                setError(err.message);
                onStale();
              }
              throw err;
            }
          }}
          onCancel={() => setIsEditing(false)}
        />
      </>
    );
  }

  return (
    <article>
      <h1 className="font-display text-2xl [overflow-wrap:anywhere] [text-wrap:balance] md:text-[28px] md:leading-tight">
        {decision.title}
      </h1>
      <p className="mt-2 text-ink-muted">
        <span className={`font-semibold ${TONE[status.tone]}`}>{status.text}</span>
        {", written "}
        {author && `by ${author} `}on {formatDate(decision.createdAt)}, for{" "}
        {project?.name ?? "the whole workspace"}
      </p>

      {(rights.decide || rights.edit || rights.retire) && (
        <div className="mt-5 flex flex-wrap items-center gap-2">
          {rights.decide && (
            <>
              <button type="button" onClick={() => setMove("accept")} className={BUTTON_PRIMARY}>
                Accept
              </button>
              <button type="button" onClick={() => setMove("reject")} className={BUTTON_SECONDARY}>
                Reject
              </button>
            </>
          )}
          {rights.edit && (
            <button
              type="button"
              onClick={() => {
                setError(null);
                setIsEditing(true);
              }}
              className={rights.decide ? BUTTON_QUIET : BUTTON_SECONDARY}
            >
              Edit
            </button>
          )}
          {rights.retire && (
            <button
              type="button"
              onClick={() => setMove("deprecate")}
              className={BUTTON_SECONDARY}
            >
              Mark as no longer used
            </button>
          )}
          {rights.edit && !rights.decide && (
            <p className="text-[13px] text-ink-muted">An admin or owner accepts or rejects it.</p>
          )}
        </div>
      )}

      {error && (
        <p role="alert" className={`${ALERT} mt-5`}>
          {error}
        </p>
      )}

      {QUESTIONS.map(({ key, title }) => (
        <section key={key} className="mt-8">
          <h2 className="font-semibold">{title}</h2>
          <FormattedText
            text={decision[key]}
            className="mt-1.5 max-w-[68ch] text-[15px] leading-relaxed text-ink-secondary"
          />
        </section>
      ))}

      <DecisionWork
        workspaceId={workspace.id}
        projects={projects}
        decision={decision}
        canLink={rights.link}
        onChanged={onStale}
      />

      {move && (
        <Dialog title={MOVES[move].title} onClose={() => setMove(null)} locked={isMoving}>
          <p className="text-ink-secondary">{MOVES[move].text}</p>
          <div className="mt-6 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setMove(null)}
              disabled={isMoving}
              className={BUTTON_SECONDARY}
            >
              Cancel
            </button>
            <button
              type="button"
              data-first-field
              onClick={() => void make(move)}
              disabled={isMoving}
              className={MOVES[move].look}
            >
              {isMoving ? "Saving…" : MOVES[move].button}
            </button>
          </div>
        </Dialog>
      )}
    </article>
  );
};
