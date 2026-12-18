import React, { useState } from "react";
import { Brand } from "../components/Brand";
import { api, type DemoSession } from "../api/api";
import { TryDemoButton } from "../components/TryDemoButton";

interface AuthGateProps {
  onAuthenticated: () => void;
  /** Called when "Try the demo" has signed in a throwaway account. */
  onDemoStarted: (session: DemoSession) => void;
  /** Which form to open first. Defaults to sign in. */
  initialMode?: AuthMode;
  /** When given, a way back to the page the visitor came from. */
  onBack?: () => void;
}

export type AuthMode = "login" | "register";

export const AuthGate: React.FC<AuthGateProps> = ({
  onAuthenticated,
  onDemoStarted,
  initialMode = "login",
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

  return (
    <div className="fixed inset-0 flex items-center justify-center bg-page p-4 font-sans text-xs select-none">
      <div className="w-full max-w-md space-y-6 rounded-2xl border border-line bg-surface p-8 shadow-sm">
        <div className="space-y-1">
          {onBack ? (
            <a
              href="/"
              onClick={(event) => {
                if (
                  event.button === 0 &&
                  !event.metaKey &&
                  !event.ctrlKey &&
                  !event.shiftKey &&
                  !event.altKey
                ) {
                  event.preventDefault();
                  onBack();
                }
              }}
              aria-label="DevForge home"
              className="inline-block rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
            >
              <Brand className="text-xl" />
            </a>
          ) : (
            <Brand className="text-xl" />
          )}
          <h1 className="pt-2 font-display text-3xl text-ink">
            {mode === "login" ? "Sign in" : "Create account"}
          </h1>

          <p className="text-xs text-ink-muted">
            {mode === "login"
              ? "Sign in to access your engineering workspace."
              : "Register your DevForge account."}
          </p>
        </div>

        <div className="grid grid-cols-2 rounded-full border border-line bg-subtle p-1 gap-1">
          <button
            type="button"
            onClick={() => switchMode("login")}
            className={`rounded-full py-1.5 text-xs font-semibold transition ${
              mode === "login"
                ? "bg-card text-ink shadow-xs"
                : "text-ink-muted hover:text-ink"
            }`}
          >
            Sign in
          </button>

          <button
            type="button"
            onClick={() => switchMode("register")}
            className={`rounded-full py-1.5 text-xs font-semibold transition ${
              mode === "register"
                ? "bg-card text-ink shadow-xs"
                : "text-ink-muted hover:text-ink"
            }`}
          >
            Register
          </button>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
            {error}
          </div>
        )}

        <form
          onSubmit={handleSubmit}
          className="space-y-4"
        >
          {mode === "register" && (
            <div>
              <label className="mb-1 block font-sans text-xs font-semibold text-ink-muted">
                Display Name
              </label>

              <input
                type="text"
                required
                maxLength={80}
                value={displayName}
                onChange={(event) =>
                  setDisplayName(event.target.value)
                }
                placeholder="Your name"
                className="w-full rounded-lg border border-line bg-card px-3.5 py-2 text-xs text-ink placeholder:text-ink-muted outline-none transition focus:border-focus focus:ring-1 focus:ring-focus/10"
              />
            </div>
          )}

          <div>
            <label className="mb-1 block font-sans text-xs font-semibold text-ink-muted">
              Email
            </label>

            <input
              type="email"
              required
              value={email}
              onChange={(event) =>
                setEmail(event.target.value)
              }
              placeholder="you@example.com"
              className="w-full rounded-lg border border-line bg-card px-3.5 py-2 text-xs text-ink placeholder:text-ink-muted outline-none transition focus:border-focus focus:ring-1 focus:ring-focus/10"
            />
          </div>

          <div>
            <label className="mb-1 block font-sans text-xs font-semibold text-ink-muted">
              Password
            </label>

            <input
              type="password"
              required
              minLength={8}
              maxLength={128}
              value={password}
              onChange={(event) =>
                setPassword(event.target.value)
              }
              placeholder="Minimum 8 characters"
              className="w-full rounded-lg border border-line bg-card px-3.5 py-2 text-xs text-ink placeholder:text-ink-muted outline-none transition focus:border-focus focus:ring-1 focus:ring-focus/10"
            />
          </div>

          <button
            type="submit"
            disabled={
              isSubmitting ||
              !email.trim() ||
              !password ||
              (mode === "register" &&
                !displayName.trim())
            }
            className="w-full rounded-full bg-accent px-4 py-2.5 text-xs font-semibold text-accent-fg shadow-xs transition hover:bg-accent-hover disabled:opacity-40"
          >
            {isSubmitting
              ? "Please wait…"
              : mode === "login"
                ? "Sign in"
                : "Create account"}
          </button>
        </form>

        <div className="space-y-2 border-t border-line pt-5 text-center">
          <p className="text-xs text-ink-muted">
            Just looking? No account needed.
          </p>
          <TryDemoButton
            onStarted={onDemoStarted}
            className="w-full justify-center rounded-full border border-line-strong px-4 py-2.5 text-xs font-semibold text-ink transition hover:bg-ink/5"
          />
        </div>
      </div>
    </div>
  );
};