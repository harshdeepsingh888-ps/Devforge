import React, { useEffect, useId, useState } from "react";
import { ExternalLink } from "lucide-react";

import { api } from "../../api/api";
import { useLoad } from "../../hooks/useLoad";
import { formatWhen } from "../../services/activity-labels";
import { newWebhookPage } from "../../services/repositories";
import type { ConnectedRepository } from "../../types/api.types";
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
  const page = newWebhookPage(repository);
  const isWaiting = repository.lastDeliveryAt === null;

  // The person is on GitHub in another tab meanwhile. Look again as they return.
  useEffect(() => {
    if (!isWaiting) return;
    window.addEventListener("focus", onCheck);
    return () => window.removeEventListener("focus", onCheck);
  }, [isWaiting, onCheck]);

  return (
    <Dialog title="Set up the webhook" onClose={onClose}>
      <p className="text-ink-secondary [overflow-wrap:anywhere]">
        Add a webhook to <span className="font-medium text-ink">{repository.name}</span> on
        GitHub with these values.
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
              hint="Treat it like a password: whoever has it can add commits here."
            />
            <div>
              <p className={FIELD_LABEL}>Which events</p>
              <p className="font-medium">Just the push event</p>
            </div>
          </div>

          {page && (
            <a
              href={page}
              target="_blank"
              rel="noreferrer"
              className={`${isWaiting ? BUTTON_PRIMARY : BUTTON_SECONDARY} mt-6`}
            >
              Open GitHub's webhook form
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

const CopyField: React.FC<{
  label: string;
  value: string;
  isSecret?: boolean;
  hint?: string;
}> = ({ label, value, isSecret = false, hint }) => {
  const id = useId();
  const [isShown, setIsShown] = useState(!isSecret);
  const [copied, setCopied] = useState<"yes" | "failed" | null>(null);

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied("yes");
    } catch {
      // Then it has to be selected by hand, so it must be readable.
      setIsShown(true);
      setCopied("failed");
    }
  };

  return (
    <div>
      <label htmlFor={id} className={FIELD_LABEL}>
        {label}
      </label>
      <div className="flex gap-2">
        <input
          id={id}
          // Not type="password": browsers would offer to save it.
          type="text"
          readOnly
          autoComplete="off"
          value={isShown ? value : "•".repeat(24)}
          onFocus={(event) => event.target.select()}
          className="field min-w-0 flex-1"
        />
        {isSecret && (
          <button
            type="button"
            onClick={() => setIsShown((shown) => !shown)}
            aria-label={isShown ? `Hide ${label}` : `Show ${label}`}
            className={BUTTON_SECONDARY}
          >
            {isShown ? "Hide" : "Show"}
          </button>
        )}
        <button
          type="button"
          onClick={() => void copy()}
          aria-label={`Copy ${label}`}
          className={BUTTON_SECONDARY}
        >
          {copied === "yes" ? "Copied" : "Copy"}
        </button>
      </div>
      <p role="status" className="sr-only">
        {copied === "yes" ? `${label} copied` : ""}
      </p>
      {copied === "failed" ? (
        <p role="alert" className="mt-1.5 text-[13px] text-danger">
          The browser did not allow copying. Select the text and copy it yourself.
        </p>
      ) : (
        hint && <p className="mt-1.5 text-[13px] text-ink-muted">{hint}</p>
      )}
    </div>
  );
};
