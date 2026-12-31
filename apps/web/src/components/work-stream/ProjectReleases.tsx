import React, { useEffect, useState } from "react";

import { api } from "../../api/api";
import { RouteLink } from "../../context/NavigateContext";
import { formatWhen } from "../../services/activity-labels";
import { itemCount } from "../../services/item-selection";
import { daysAgo, releaseAsText } from "../../services/standing";
import type {
  ProjectRelease,
  ProjectReleases as Releases,
  ProjectStanding,
} from "../../types/api.types";
import { CopyFallback, useCopy } from "../ui/copy-text";
import { Dialog } from "../ui/Dialog";
import { ALERT, BUTTON_PRIMARY, BUTTON_QUIET, BUTTON_SECONDARY } from "../ui/controls";

const NAME_MAX_LENGTH = 50;
const SHOWN_AT_FIRST = 3;

interface Place {
  workspaceId: string;
  projectId: string;
}

/** Which version had what in it, and what waits for the next one. */
export const ProjectReleases: React.FC<
  {
    /** The page around it. When that is read again, so is this. */
    standing: ProjectStanding;
    projectName: string;
    canEdit: boolean;
  } & Place
> = ({ standing, projectName, canEdit, workspaceId, projectId }) => {
  const [loaded, setLoaded] = useState<Releases | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [isReleasing, setIsReleasing] = useState(false);
  const [removing, setRemoving] = useState<ProjectRelease | null>(null);
  const [showsAll, setShowsAll] = useState(false);

  useEffect(() => {
    let isCurrent = true;
    api.getProjectReleases(workspaceId, projectId).then(
      (found) => {
        if (!isCurrent) return;
        setLoaded(found);
        setFailed(false);
      },
      () => isCurrent && setFailed(true),
    );
    return () => {
      isCurrent = false;
    };
  }, [workspaceId, projectId, standing, attempt]);

  if (!loaded) {
    if (!failed) return null;
    return (
      <div role="alert">
        <p className="mb-3 text-ink-secondary">The releases could not be loaded.</p>
        <button
          type="button"
          onClick={() => setAttempt((current) => current + 1)}
          className={BUTTON_SECONDARY}
        >
          Try again
        </button>
      </div>
    );
  }

  const { unreleased, releases } = loaded;
  if (releases.length === 0 && (unreleased.length === 0 || !canEdit)) return null;
  const shown = showsAll ? releases : releases.slice(0, SHOWN_AT_FIRST);

  return (
    <section aria-labelledby="releases">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h2 id="releases" className="font-display text-base">
          Releases
        </h2>
        {canEdit && unreleased.length > 0 && (
          <button
            type="button"
            onClick={() => setIsReleasing(true)}
            className={`${BUTTON_SECONDARY} ml-auto`}
          >
            Release…
          </button>
        )}
      </div>
      <p className="mt-0.5 text-[13px] text-ink-muted">
        {unreleased.length === 0
          ? "Everything that is finished is in a release."
          : `${itemCount(unreleased.length)} finished and not released yet.`}
      </p>
      {releases.length > 0 && (
        <ul className="mt-2 divide-y divide-line border-y border-line">
          {shown.map((release) => (
            <ReleaseRow
              key={release.id}
              release={release}
              projectName={projectName}
              workspaceId={workspaceId}
              projectId={projectId}
              onRemove={canEdit && release.canRemove ? () => setRemoving(release) : null}
            />
          ))}
        </ul>
      )}
      {releases.length > shown.length && (
        <button type="button" onClick={() => setShowsAll(true)} className={`${BUTTON_QUIET} mt-2`}>
          Show all {releases.length}
        </button>
      )}

      {isReleasing && (
        <ReleaseDialog
          unreleased={unreleased}
          lastName={releases[0]?.name}
          onClose={() => setIsReleasing(false)}
          onRelease={async (name) => {
            setLoaded(await api.addProjectRelease(workspaceId, projectId, name));
            setIsReleasing(false);
          }}
        />
      )}
      {removing && (
        <RemoveDialog
          release={removing}
          onClose={() => setRemoving(null)}
          onRemove={async () => {
            await api.removeProjectRelease(workspaceId, projectId, removing.id);
            setRemoving(null);
            setAttempt((current) => current + 1);
          }}
        />
      )}
    </section>
  );
};

const ReleaseRow: React.FC<
  { release: ProjectRelease; projectName: string; onRemove: (() => void) | null } & Place
> = ({ release, projectName, onRemove, ...place }) => {
  const text = releaseAsText(projectName, release);
  const { copied, copy } = useCopy(text);

  return (
    <li className="py-3">
      <details>
        <summary className="cursor-pointer marker:text-ink-muted">
          <span className="font-medium [overflow-wrap:anywhere]">{release.name}</span>
          <span className="mt-0.5 block text-[13px] text-ink-muted">
            {itemCount(release.items.length)}, {formatWhen(release.releasedAt)} (
            {daysAgo(release.releasedAt)}){release.by && `, ${release.by}`}
          </span>
        </summary>
        <ul className="mt-3 space-y-1.5">
          {release.items.map((item) => (
            <li key={item.id} className="[overflow-wrap:anywhere]">
              <RouteLink
                to={{ kind: "work-item", ...place, itemId: item.id }}
                className="hover:underline"
              >
                {item.title}
              </RouteLink>{" "}
              <span className="text-[13px] text-ink-muted">{item.key}</span>
            </li>
          ))}
        </ul>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={copy} className={BUTTON_SECONDARY}>
            {copied === "yes" ? "Copied" : "Copy as text"}
          </button>
          {onRemove && (
            <button type="button" onClick={onRemove} className={BUTTON_QUIET}>
              Remove…
            </button>
          )}
        </div>
        <p role="status" className="sr-only">
          {copied === "yes" ? "The release is copied" : ""}
        </p>
        {copied === "failed" && <CopyFallback label={`${release.name} as text`} text={text} />}
      </details>
    </li>
  );
};

/** Runs what a dialog is for, and says what went wrong. */
function useSaving(save: () => Promise<void>) {
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (): Promise<void> => {
    if (isSaving) return;
    setIsSaving(true);
    setError(null);
    try {
      await save();
    } catch (err) {
      setError(err instanceof Error ? err.message : "That did not work.");
      setIsSaving(false);
    }
  };
  return { isSaving, error, run };
}

const ReleaseDialog: React.FC<{
  unreleased: Releases["unreleased"];
  lastName: string | undefined;
  onClose: () => void;
  onRelease: (name: string) => Promise<void>;
}> = ({ unreleased, lastName, onClose, onRelease }) => {
  const [name, setName] = useState("");
  const { isSaving, error, run } = useSaving(() => onRelease(name.trim()));

  return (
    <Dialog title={`Release ${itemCount(unreleased.length)}`} onClose={onClose} locked={isSaving}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (name.trim()) void run();
        }}
      >
        <label className="block">
          <span className="mb-1 block text-[13px] text-ink-secondary">
            Version{lastName && `, the last one was ${lastName}`}
          </span>
          <input
            data-first-field
            required
            maxLength={NAME_MAX_LENGTH}
            autoComplete="off"
            value={name}
            onChange={(event) => setName(event.target.value)}
            className="field h-10"
          />
        </label>
        <ul className="mt-4 max-h-60 space-y-1.5 overflow-y-auto" tabIndex={0} aria-label="What is in it">
          {unreleased.map((item) => (
            <li key={item.id} className="[overflow-wrap:anywhere]">
              {item.title} <span className="text-[13px] text-ink-muted">{item.key}</span>
            </li>
          ))}
        </ul>
        <p className="mt-4 text-[13px] text-ink-muted">
          This writes down what went out. It does not deploy anything.
        </p>
        {error && (
          <p role="alert" className={`${ALERT} mt-3`}>
            {error}
          </p>
        )}
        <div className="mt-6 flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={isSaving} className={BUTTON_SECONDARY}>
            Cancel
          </button>
          <button type="submit" disabled={!name.trim() || isSaving} className={BUTTON_PRIMARY}>
            {isSaving ? "Releasing…" : "Release"}
          </button>
        </div>
      </form>
    </Dialog>
  );
};

const RemoveDialog: React.FC<{
  release: ProjectRelease;
  onClose: () => void;
  onRemove: () => Promise<void>;
}> = ({ release, onClose, onRemove }) => {
  const { isSaving, error, run } = useSaving(onRemove);
  return (
    <Dialog title={`Remove the release ${release.name}?`} onClose={onClose} locked={isSaving}>
      <p className="text-ink-secondary">
        Its items stay as they are. Those in no other release count as not released again.
      </p>
      {error && (
        <p role="alert" className={`${ALERT} mt-3`}>
          {error}
        </p>
      )}
      <div className="mt-6 flex justify-end gap-2">
        <button type="button" onClick={onClose} disabled={isSaving} className={BUTTON_SECONDARY}>
          Cancel
        </button>
        <button type="button" onClick={() => void run()} disabled={isSaving} className={BUTTON_PRIMARY}>
          {isSaving ? "Removing…" : "Remove"}
        </button>
      </div>
    </Dialog>
  );
};
