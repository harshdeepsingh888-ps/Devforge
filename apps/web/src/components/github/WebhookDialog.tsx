import React, { useEffect } from "react";
import { ExternalLink } from "lucide-react";

import { api } from "../../api/api";
import { useLoad } from "../../hooks/useLoad";
import { formatWhen } from "../../services/activity-labels";
import { newWebhookPage, webhooksPage } from "../../services/repositories";
import type { ConnectedRepository } from "../../types/api.types";
import { CopyField } from "../ui/CopyField";
import { Dialog } from "../ui/Dialog";
import { ALERT, BUTTON_PRIMARY, BUTTON_SECONDARY, FIELD_LABEL } from "../ui/controls";

/**
 * What to enter on GitHub. The secret is fetched when this opens and is gone when
 * it closes: it is never stored in the browser.
 */
export const WebhookDialog: React.FC<{
  workspaceId: string;
  repository: ConnectedRepository;
  /** Ask again whether GitHub has been in touch. */
  onCheck: () => void;
  onClose: () => void;
}> = ({ workspaceId, repository, onCheck, onClose }) => {
  const { data, error, reload } = useLoad(repository.id, () =>
    api.getRepositoryWebhook(workspaceId, repository.id),
  );
  const isWaiting = repository.lastDeliveryAt === null;
  const page = isWaiting ? newWebhookPage(repository) : webhooksPage(repository);

  // The person is on GitHub in another tab meanwhile. Look again as they return.
  useEffect(() => {
    if (!isWaiting) return;
    window.addEventListener("focus", onCheck);
    return () => window.removeEventListener("focus", onCheck);
  }, [isWaiting, onCheck]);

  return (
    <Dialog title={isWaiting ? "Set up the webhook" : "Webhook settings"} onClose={onClose}>
      <p className="text-ink-secondary [overflow-wrap:anywhere]">
        {isWaiting ? "Add a webhook to " : "The webhook of "}
        <span className="font-medium text-ink">{repository.name}</span>
        {isWaiting ? " on GitHub with these values." : " on GitHub needs these values."}
      </p>

      {error ? (
        <div role="alert" className="mt-4">
          <p className={ALERT}>
            {error instanceof Error ? error.message : "The values could not be loaded."}
          </p>
          <button type="button" onClick={reload} className={`${BUTTON_SECONDARY} mt-3`}>
            Try again
          </button>
        </div>
      ) : !data ? (
        <p role="status" className="mt-4 text-ink-muted">
          Loading the values…
        </p>
      ) : (
        <>
          <div className="mt-5 space-y-4">
            <CopyField label="Payload URL" value={window.location.origin + data.path} />
            <div>
              <p className={FIELD_LABEL}>Content type</p>
              <p className="font-medium">application/json</p>
            </div>
            <CopyField
              label="Secret"
              value={data.secret}
              isSecret
              hint="Treat it like a password: whoever has it can add commits and pull requests here."
            />
            <div>
              <p className={FIELD_LABEL}>Which events</p>
              <p className="font-medium">
                Let me select individual events: Pushes and Pull requests
              </p>
              <p className="mt-1 text-[13px] text-ink-muted">
                Pushes bring commits. Pull requests show on the items they name.
              </p>
            </div>
          </div>

          {page && (
            <a
              href={page}
              target="_blank"
              rel="noreferrer"
              className={`${isWaiting ? BUTTON_PRIMARY : BUTTON_SECONDARY} mt-6`}
            >
              {isWaiting ? "Open GitHub's webhook form" : "Open the webhooks on GitHub"}
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
            </a>
          )}
        </>
      )}

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
        <p role="status" className="min-w-0 flex-1 basis-52 text-[13px]">
          {isWaiting ? (
            <span className="text-ink-secondary">
              Waiting for GitHub. It sends a test as soon as the webhook is saved.
            </span>
          ) : (
            <span className="font-medium text-cool">
              Connected. Last heard from GitHub {formatWhen(repository.lastDeliveryAt)}.
            </span>
          )}
        </p>
        <button
          type="button"
          onClick={isWaiting ? onCheck : onClose}
          className={BUTTON_SECONDARY}
        >
          {isWaiting ? "Check now" : "Done"}
        </button>
      </div>
    </Dialog>
  );
};
