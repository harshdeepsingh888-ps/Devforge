import React, { useState } from "react";
import { Gate } from "../components/Gate";
import { inApp } from "../components/in-app";
import {
  ALERT,
  BUTTON_PRIMARY,
  BUTTON_SECONDARY,
  FIELD_LABEL,
} from "../components/ui/controls";
import { api, type DemoSession } from "../api/api";
import { TryDemoButton } from "../components/TryDemoButton";

interface AuthGateProps {
  onAuthenticated: () => void;
  /** Called when "Try the demo" has signed in a throwaway account. */
  onDemoStarted: (session: DemoSession) => void;
  /** Which form to open first. Defaults to sign in. */
  initialMode?: AuthMode;
  /** An assistant waits for this sign-in; a demo account could not let it in. */
  isForAssistant?: boolean;
  /** When given, a way to the landing page. */
  onBack?: () => void;
}

export type AuthMode = "login" | "register";

const TEXT_LINK =
  "font-semibold text-ink underline decoration-accent decoration-2 underline-offset-4 hover:text-accent";

export const AuthGate: React.FC<AuthGateProps> = ({
  onAuthenticated,
  onDemoStarted,
  initialMode = "login",
  isForAssistant = false,
  onBack,
}) => {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();

    if (!email.trim() || !password) {
      return;
    }

    if (mode === "register" && !displayName.trim()) {
      return;
    }

    try {
      setIsSubmitting(true);
      setError(null);

      if (mode === "login") {
        await api.login(email.trim(), password);
      } else {
        await api.register(
          email.trim(),
          password,
          displayName.trim(),
        );
      }

      onAuthenticated();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Authentication failed",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setError(null);
  };

  const isRegistering = mode === "register";

  return (
    <Gate
      title={isRegistering ? "Create your account" : "Sign in"}
      intro={isForAssistant && "An assistant wants to connect to DevForge. Sign in to see what it asks for."}
      onHome={onBack}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {isRegistering && (
          <div>
            <label htmlFor="auth-name" className={FIELD_LABEL}>
              Your name
            </label>
            <input
              id="auth-name"
              type="text"
              required
              maxLength={80}
              autoComplete="name"
              value={displayName}
              onChange={(event) => setDisplayName(event.target.value)}
              className="field h-11"
            />
          </div>
        )}

        <div>
          <label htmlFor="auth-email" className={FIELD_LABEL}>
            Email
          </label>
          <input
            id="auth-email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className="field h-11"
          />
        </div>

        <div>
          <label htmlFor="auth-password" className={FIELD_LABEL}>
            Password
          </label>
          <input
            id="auth-password"
            type="password"
            required
            minLength={8}
            maxLength={128}
            autoComplete={isRegistering ? "new-password" : "current-password"}
            aria-describedby={isRegistering ? "auth-password-note" : undefined}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className="field h-11"
          />
          {isRegistering && (
            <p id="auth-password-note" className="mt-1.5 text-[13px] text-ink-muted">
              At least 8 characters.
            </p>
          )}
        </div>

        {error && (
          <p role="alert" className={ALERT}>
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={
            isSubmitting ||
            !email.trim() ||
            !password ||
            (isRegistering && !displayName.trim())
          }
          className={`${BUTTON_PRIMARY} h-11 w-full md:h-11`}
        >
          {isSubmitting
            ? "One moment…"
            : isRegistering
              ? "Create account"
              : "Sign in"}
        </button>
      </form>

      <p className="mt-5 text-ink-secondary">
        {isRegistering ? "Already have an account?" : "New here?"}{" "}
        <button
          type="button"
          onClick={() => switchMode(isRegistering ? "login" : "register")}
          className={TEXT_LINK}
        >
          {isRegistering ? "Sign in" : "Create an account"}
        </button>
      </p>

      {!isForAssistant && (
        <div className="mt-10 flex flex-wrap items-center gap-x-4 gap-y-3 border-t border-line pt-6">
          <p className="min-w-0 flex-1 text-ink-secondary">
            Only looking?{" "}
            {onBack && (
              <>
                <a href="/" onClick={inApp(onBack)} className={TEXT_LINK}>
                  See what DevForge does
                </a>
                .{" "}
              </>
            )}
            The demo needs no account.
          </p>
          <TryDemoButton onStarted={onDemoStarted} className={BUTTON_SECONDARY} />
        </div>
      )}
    </Gate>
  );
};
