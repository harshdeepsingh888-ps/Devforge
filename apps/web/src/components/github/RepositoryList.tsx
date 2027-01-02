import React, { useState } from "react";
import { Plus } from "lucide-react";

import { api } from "../../api/api";
import { useLoad } from "../../hooks/useLoad";
import { formatWhen } from "../../services/activity-labels";
import { canManageInvitations } from "../../services/invitations";
import { commitCountLabel, missedMessage } from "../../services/repositories";
import { commitHref } from "../../services/thread-labels";
import type { ConnectedRepository, Project, Workspace } from "../../types/api.types";
import { Choice } from "../work-stream/Choice";
import { BUTTON_PRIMARY, BUTTON_QUIET, BUTTON_SECONDARY } from "../ui/controls";
import { ConnectRepositoryDialog } from "./ConnectRepositoryDialog";
import { RemoveRepositoryDialog } from "./RemoveRepositoryDialog";
import { WebhookDialog } from "./WebhookDialog";

type OpenDialog =
  | { kind: "connect" }
  | { kind: "webhook" | "remove"; repositoryId: string };

/** The repositories whose pushes reach this workspace. */
export const RepositoryList: React.FC<{ workspace: Workspace }> = ({ workspace }) => {
  const { data, error, reload } = useLoad(workspace.id, async () => {
    const [connected, projects] = await Promise.all([
      api.getRepositories(workspace.id),
      api.getProjects(workspace.id),
    ]);
    return { ...connected, projects };
  });
  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  const isAdmin = canManageInvitations(workspace.membership?.role);
  const mayConnect = isAdmin && data?.canConnect === true;
  const role = workspace.membership?.role;
  const mayCheck = data?.canConnect === true && role !== undefined && role !== "VIEWER";
  const repositories = data?.repositories ?? [];
  const projects = data?.projects ?? [];
  const hasButton = mayConnect && repositories.length > 0;
  const isOpen = ({ status }: Project): boolean => status !== "ARCHIVED";
  const chosen =
    dialog && "repositoryId" in dialog
      ? repositories.find(({ id }) => id === dialog.repositoryId)
      : undefined;

  const connect = (
    <button
      type="button"
      onClick={() => setDialog({ kind: "connect" })}
      className={BUTTON_PRIMARY}
    >
      <Plus className="h-4 w-4" strokeWidth={2.5} aria-hidden="true" />
      Connect a repository
    </button>
  );
  const whoConnects = !data
    ? null
    : !data.canConnect
      ? "This demo shows sample data. In a workspace of your own you can connect a real repository here."
      : !isAdmin
        ? "An admin or owner of this workspace can connect a repository."
        : null;

  return (
    <>
      <header
        className={`${hasButton ? "flex" : "hidden md:flex"} min-h-14 shrink-0 items-center justify-end gap-4 border-b border-line px-4 md:justify-between md:px-6 md:pt-3`}
      >
        <h1 className="hidden font-display text-xl md:block">GitHub</h1>
        {hasButton && connect}
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-8 md:px-6">
        <div className="max-w-[880px]">
          {error ? (
            <div role="alert" className="pt-6">
              <p className="mb-4 text-ink-secondary">Repositories could not be loaded.</p>
              <button type="button" onClick={reload} className={BUTTON_SECONDARY}>
                Try again
              </button>
            </div>
          ) : !data ? (
            <p role="status" className="pt-6 text-ink-muted">
              Loading repositories…
            </p>
          ) : repositories.length === 0 ? (
            <div className="max-w-[60ch] pt-8">
              <h2 className="font-display text-2xl [text-wrap:balance]">
                No repository is connected yet
              </h2>
              <p className="mt-3 text-ink-secondary">
                Once one is, put an item's key in a commit message, as in{" "}
                <span className="whitespace-nowrap font-medium text-ink">
                  fix the coupon (CR-42)
                </span>
                . When you push, the commit shows up on that item.
              </p>
              {mayConnect && <div className="mt-5">{connect}</div>}
            </div>
          ) : (
            <>
              <p className="max-w-[60ch] pb-5 pt-6 text-ink-secondary">
                A pushed commit shows up on every item whose key is in its message. So does a
                pull request that names an item. The webhook on GitHub should send both.
              </p>
              <ul className="border-b border-line">
                {repositories.map((repository) => (
                  <RepositoryRow
                    key={repository.id}
                    repository={repository}
                    projects={projects.filter(
                      (project) => isOpen(project) || project.id === repository.projectId,
                    )}
                    onChooseProject={
                      mayConnect
                        ? async (projectId) => {
                            await api.setRepositoryProject(workspace.id, repository.id, projectId);
                            reload();
                          }
                        : undefined
                    }
                    onCheck={
                      mayCheck && repository.lastDeliveryAt
                        ? async () => {
                            const { newCommits, pullRequests } = await api.fetchMissedCommits(
                              workspace.id,
                              repository.id,
                            );
                            if (newCommits > 0) reload();
                            return missedMessage(newCommits, pullRequests);
                          }
                        : undefined
                    }
                    onSetMoves={
                      mayConnect
                        ? async (movesItems) => {
                            await api.setCommitsMoveItems(workspace.id, repository.id, movesItems);
                            reload();
                          }
                        : undefined
                    }
                    onSetUp={
                      mayConnect
                        ? () => setDialog({ kind: "webhook", repositoryId: repository.id })
                        : undefined
                    }
                    onRemove={
                      mayConnect && repository.commitCount === 0
                        ? () => setDialog({ kind: "remove", repositoryId: repository.id })
                        : undefined
                    }
                  />
                ))}
              </ul>
            </>
          )}
          {whoConnects && (
            <p className="mt-5 max-w-[60ch] text-[13px] text-ink-muted">{whoConnects}</p>
          )}
        </div>
      </div>

      {dialog?.kind === "connect" && (
        <ConnectRepositoryDialog
          workspaceId={workspace.id}
          projects={projects.filter(isOpen)}
          onClose={() => setDialog(null)}
          onConnected={(repositoryId) => {
            reload();
            setDialog({ kind: "webhook", repositoryId });
          }}
        />
      )}
      {dialog?.kind === "webhook" && chosen && (
        <WebhookDialog
          workspaceId={workspace.id}
          repository={chosen}
          onCheck={reload}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "remove" && chosen && (
        <RemoveRepositoryDialog
          workspaceId={workspace.id}
          repository={chosen}
          onClose={() => setDialog(null)}
          onRemoved={() => {
            setDialog(null);
            reload();
          }}
        />
      )}
    </>
  );
};

const RepositoryRow: React.FC<{
  repository: ConnectedRepository;
  projects: readonly Project[];
  onChooseProject?: ((projectId: string | null) => Promise<void>) | undefined;
  /** Asks GitHub for what its webhook did not report, and says what came of it. */
  onCheck?: (() => Promise<string>) | undefined;
  onSetMoves?: ((movesItems: boolean) => Promise<void>) | undefined;
  onSetUp?: (() => void) | undefined;
  onRemove?: (() => void) | undefined;
}> = ({ repository, projects, onChooseProject, onCheck, onSetMoves, onSetUp, onRemove }) => {
  const href = commitHref(repository.url);
  const [isChecking, setIsChecking] = useState(false);
  const [outcome, setOutcome] = useState<{ text: string; failed: boolean } | null>(null);

  const handleCheck = async (check: () => Promise<string>): Promise<void> => {
    setIsChecking(true);
    setOutcome(null);
    try {
      setOutcome({ text: await check(), failed: false });
    } catch (err) {
      setOutcome({
        text: err instanceof Error ? err.message : "GitHub could not be asked.",
        failed: true,
      });
    } finally {
      setIsChecking(false);
    }
  };

  const [isSwitching, setIsSwitching] = useState(false);
  const handleChange = async (change: () => Promise<void>): Promise<void> => {
    setIsSwitching(true);
    setOutcome(null);
    try {
      await change();
    } catch (err) {
      setOutcome({
        text: err instanceof Error ? err.message : "This could not be changed.",
        failed: true,
      });
    } finally {
      setIsSwitching(false);
    }
  };

  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line px-2 py-3">
      <div className="min-w-0 flex-1 basis-60">
        {href ? (
          <a
            href={href}
            target="_blank"
            rel="noreferrer"
            className="font-medium underline-offset-2 [overflow-wrap:anywhere] hover:underline"
          >
            {repository.name}
          </a>
        ) : (
          <span className="font-medium [overflow-wrap:anywhere]">{repository.name}</span>
        )}
        <p className="mt-0.5 text-[13px] text-ink-muted">
          {repository.lastDeliveryAt ? (
            <>
              {commitCountLabel(repository.commitCount)}, last heard from GitHub{" "}
              {formatWhen(repository.lastDeliveryAt)}
            </>
          ) : (
            <span className="text-warn">Waiting for GitHub: the webhook is not set up yet</span>
          )}
        </p>
        <p
          role="status"
          className={`text-[13px] ${outcome?.failed ? "text-warn" : "text-ink-secondary"}`}
        >
          {outcome?.text}
        </p>
      </div>
      <div className="-ml-2.5 flex flex-wrap items-center gap-1 sm:ml-0">
        {onCheck && (
          <button
            type="button"
            onClick={() => void handleCheck(onCheck)}
            disabled={isChecking}
            aria-label={`Get what was missed of ${repository.name}`}
            className={BUTTON_QUIET}
          >
            {isChecking ? "Asking GitHub…" : "Get what was missed"}
          </button>
        )}
        {onSetUp && (
          <button
            type="button"
            onClick={onSetUp}
            aria-label={`Webhook settings for ${repository.name}`}
            className={repository.lastDeliveryAt ? BUTTON_QUIET : `${BUTTON_SECONDARY} ml-2.5 sm:ml-0`}
          >
            {repository.lastDeliveryAt ? "Webhook settings" : "Set up webhook"}
          </button>
        )}
        {onRemove && (
          <button
            type="button"
            onClick={onRemove}
            aria-label={`Remove ${repository.name}`}
            className={BUTTON_QUIET}
          >
            Remove
          </button>
        )}
      </div>
      {onChooseProject && projects.length > 0 ? (
        <div className="basis-full py-1">
          <div className="flex items-center gap-2">
            <span aria-hidden="true" className="shrink-0">
              Project
            </span>
            <Choice
              label={`Project of ${repository.name}`}
              value={repository.projectId ?? ""}
              disabled={isSwitching}
              className="max-w-[280px]"
              onChange={(projectId) =>
                void handleChange(() => onChooseProject(projectId || null))
              }
            >
              <option value="">None, or several</option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </Choice>
          </div>
          <p className="max-w-[60ch] text-[13px] text-ink-muted">
            The Status page of that project then also lists commits that name no item.
          </p>
        </div>
      ) : (
        repository.projectId && (
          <p className="basis-full text-[13px] text-ink-muted">
            Belongs to {projects.find(({ id }) => id === repository.projectId)?.name ?? "a project"}
          </p>
        )
      )}
      {onSetMoves ? (
        <label className="flex basis-full items-start gap-2.5 py-1.5">
          <input
            type="checkbox"
            checked={repository.movesItems}
            disabled={isSwitching}
            aria-describedby={`moves-${repository.id}`}
            onChange={(event) => {
              const isOn = event.target.checked;
              void handleChange(() => onSetMoves(isOn));
            }}
            className="mt-0.5 h-4 w-4 shrink-0 accent-accent"
          />
          <span>
            Commits move their items
            <span id={`moves-${repository.id}`} className="block max-w-[60ch] text-[13px] text-ink-muted">
              The first commit that names an item starts it. “closes CR-42” on the default
              branch finishes it. Everyone who can push there can then move items this way, in
              the name of whoever ticks this.
            </span>
          </span>
        </label>
      ) : (
        repository.movesItems && (
          <p className="basis-full text-[13px] text-ink-muted">
            Commits move their items: the first one starts an item, “closes CR-42” on the default
            branch finishes it.
          </p>
        )
      )}
    </li>
  );
};
