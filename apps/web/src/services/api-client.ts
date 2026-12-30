export class ApiError extends Error {
  public statusCode: number;
  public errorType?: string;
  /** What the server sent along to act on, such as the newer item. */
  public data?: unknown;

  constructor(
    message: string,
    statusCode: number,
    errorType?: string,
    data?: unknown,
  ) {
    super(message);

    this.name = "ApiError";
    this.statusCode = statusCode;
    this.errorType = errorType;
    this.data = data;
  }
}

const ACCESS_TOKEN_KEY = "devforge_access_token";
const REFRESH_TOKEN_KEY = "devforge_refresh_token";

export function getStoredToken(): string | null {
  return localStorage.getItem(ACCESS_TOKEN_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) {
    localStorage.setItem(ACCESS_TOKEN_KEY, token);
  } else {
    localStorage.removeItem(ACCESS_TOKEN_KEY);
  }
}

export function getStoredRefreshToken(): string | null {
  return localStorage.getItem(REFRESH_TOKEN_KEY);
}

export function setStoredRefreshToken(refreshToken: string | null): void {
  if (refreshToken) {
    localStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
  } else {
    localStorage.removeItem(REFRESH_TOKEN_KEY);
  }
}

export function clearStoredTokens(): void {
  localStorage.removeItem(ACCESS_TOKEN_KEY);
  localStorage.removeItem(REFRESH_TOKEN_KEY);
}

type AuthRevokedListener = () => void;
const authRevokedListeners = new Set<AuthRevokedListener>();

export function onAuthRevoked(listener: AuthRevokedListener): () => void {
  authRevokedListeners.add(listener);
  return () => {
    authRevokedListeners.delete(listener);
  };
}

export function notifyAuthRevoked(): void {
  for (const listener of authRevokedListeners) {
    try {
      listener();
    } catch (e) {
      console.error("Error in authRevoked listener:", e);
    }
  }
}

const REFRESH_LOCK = "devforge_auth_refresh";

/** How long to look for another tab's new tokens before giving up on ours. */
const TAKE_OVER_CHECKS = 10;
const TAKE_OVER_INTERVAL_MS = 100;

let activeRefreshPromise: Promise<string> | null = null;

/**
 * Exchanges the refresh token for new tokens and returns the access token.
 *
 * Every tab shares one sign-in, and a refresh token works only once, so two
 * tabs must not both send it. Within a tab, callers share one promise. Across
 * tabs, a browser-wide lock lets one tab refresh while the others wait and
 * then use what it stored.
 *
 * Only the server rejecting the token signs the user out. If it cannot be
 * reached or answers with something else, the tokens stay for the next try.
 *
 * @param rejectedAccessToken The access token the server just refused. If
 *   storage already holds a different one, that one is returned instead.
 */
export async function refreshAuthSession(
  rejectedAccessToken?: string | null,
): Promise<string> {
  activeRefreshPromise ??= withRefreshLock(() =>
    refreshOrTakeOver(rejectedAccessToken),
  ).finally(() => {
    activeRefreshPromise = null;
  });

  return activeRefreshPromise;
}

async function withRefreshLock(task: () => Promise<string>): Promise<string> {
  // Missing in old browsers, and on plain http anywhere but localhost.
  const locks = globalThis.navigator?.locks;

  return locks ? await locks.request(REFRESH_LOCK, task) : task();
}

async function refreshOrTakeOver(
  rejectedAccessToken?: string | null,
): Promise<string> {
  const storedAccessToken = getStoredToken();

  if (
    rejectedAccessToken !== undefined &&
    storedAccessToken &&
    storedAccessToken !== rejectedAccessToken
  ) {
    return storedAccessToken;
  }

  const sentRefreshToken = getStoredRefreshToken();

  if (!sentRefreshToken) {
    return signOut("No refresh token available.");
  }

  const response = await fetch("/api/auth/refresh", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      refreshToken: sentRefreshToken,
    }),
  });

  // 400 means the stored value does not even look like a token.
  if (response.status === 401 || response.status === 400) {
    return takeOverOrSignOut(sentRefreshToken);
  }

  if (!response.ok) {
    throw new ApiError(
      `Could not renew your sign-in (${response.status}). Please try again.`,
      response.status,
    );
  }

  const data = await response.json();
  const authResult = data?.data !== undefined ? data.data : data;

  if (!authResult?.accessToken || !authResult.refreshToken) {
    throw new ApiError(
      "Could not renew your sign-in. Please try again.",
      502,
    );
  }

  // Someone signed out, or in again, while we waited. Their change wins.
  if (getStoredRefreshToken() !== sentRefreshToken) {
    return takeOverOrSignOut(sentRefreshToken);
  }

  setStoredToken(authResult.accessToken);
  setStoredRefreshToken(authResult.refreshToken);

  return authResult.accessToken as string;
}

/**
 * Our refresh token is no use any more. Without the lock, that can be because
 * another tab used it a moment ago and its new tokens are about to be stored.
 */
async function takeOverOrSignOut(sentRefreshToken: string): Promise<string> {
  const checks = globalThis.navigator?.locks ? 1 : TAKE_OVER_CHECKS;

  for (let check = 1; ; check += 1) {
    if (getStoredRefreshToken() !== sentRefreshToken) {
      return getStoredToken() ?? signOut("Signed out in another tab.");
    }

    if (check >= checks) {
      return signOut("Your session has ended.");
    }

    await new Promise((resolve) => setTimeout(resolve, TAKE_OVER_INTERVAL_MS));
  }
}

function signOut(reason: string): never {
  clearStoredTokens();
  notifyAuthRevoked();
  throw new ApiError(reason, 401, "UNAUTHORIZED");
}

/**
 * Ends the current session.
 *
 * The revoke request goes through apiFetch on purpose: if the access token has
 * expired but the refresh token is still valid, the silent refresh runs first
 * and the retried request revokes the real server session instead of leaving
 * it active. If the server rejects the refresh, refreshAuthSession has already
 * cleared the tokens and notified listeners.
 *
 * Local sign-out must succeed regardless of what the server says, so request
 * failures never propagate. A 401 is expected when the session is already
 * gone; anything else is logged for visibility.
 */
export async function logoutSession(): Promise<void> {
  const hadSession = Boolean(getStoredToken() || getStoredRefreshToken());

  try {
    if (hadSession) {
      await apiFetch<void>("/api/auth/logout", { method: "POST" });
    }
  } catch (error) {
    const alreadyRevoked =
      error instanceof ApiError && error.statusCode === 401;

    if (!alreadyRevoked) {
      console.warn(
        "Server-side logout failed; local session cleared anyway.",
        error,
      );
    }
  } finally {
    // A rejected refresh (or a 401 with no refresh token) has already cleared
    // the tokens and notified listeners. Only notify once per sign-out.
    const alreadySignedOut =
      !getStoredToken() && !getStoredRefreshToken();

    clearStoredTokens();

    if (hadSession && !alreadySignedOut) {
      notifyAuthRevoked();
    }
  }
}

export interface ApiFetchOptions extends RequestInit {
  _isRetry?: boolean;
}

export async function apiFetch<T>(
  endpoint: string,
  options: ApiFetchOptions = {},
): Promise<T> {
  const token = getStoredToken();

  const headers = new Headers(options.headers);

  /*
   * Only advertise JSON when we are actually
   * sending a request body.
   */
  if (
    options.body !== undefined &&
    options.body !== null &&
    !headers.has("Content-Type")
  ) {
    headers.set("Content-Type", "application/json");
  }

  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const response = await fetch(endpoint, {
    ...options,
    headers,
  });

  if (!response.ok) {
    const isAuthEndpoint =
      endpoint.startsWith("/api/auth/login") ||
      endpoint.startsWith("/api/auth/register") ||
      endpoint.startsWith("/api/auth/refresh");

    // Attempt silent token refresh on 401 for normal authenticated endpoints
    if (response.status === 401 && !isAuthEndpoint && !options._isRetry) {
      const refreshToken = getStoredRefreshToken();

      if (refreshToken) {
        let newAccessToken: string;

        try {
          newAccessToken = await refreshAuthSession(token);
        } catch (refreshError) {
          // The server could not be asked, so nobody is signed out. The caller
          // must not see a 401 here: the app takes that as "signed out".
          if (
            !(refreshError instanceof ApiError) ||
            refreshError.statusCode !== 401
          ) {
            throw refreshError;
          }

          // Signed out: refreshAuthSession already cleared the tokens and
          // notified listeners. Surface the original 401 to the caller.
          let errorData: { message?: string; error?: string } = {};
          try {
            errorData = await response.json();
          } catch {}

          const message =
            errorData.message ||
            errorData.error ||
            `HTTP error ${response.status}: ${response.statusText}`;

          throw new ApiError(message, 401, errorData.error);
        }

        /*
         * Refresh succeeded: retry exactly once. The retried request's own
         * outcome (including a 403, 404 or 500) propagates unchanged; it is
         * deliberately outside the try above so it can never be mistaken
         * for an authentication failure.
         */
        const retryHeaders = new Headers(options.headers);
        if (
          options.body !== undefined &&
          options.body !== null &&
          !retryHeaders.has("Content-Type")
        ) {
          retryHeaders.set("Content-Type", "application/json");
        }
        retryHeaders.set("Authorization", `Bearer ${newAccessToken}`);

        return apiFetch<T>(endpoint, {
          ...options,
          headers: retryHeaders,
          _isRetry: true,
        });
      } else {
        // No refresh token available -> clear stored access token and notify
        clearStoredTokens();
        notifyAuthRevoked();
      }
    }

    let errorData: {
      message?: string;
      error?: string;
      data?: unknown;
    } = {};

    try {
      errorData = await response.json();
    } catch {
      // Response body may not contain JSON.
    }

    const message =
      errorData.message ||
      errorData.error ||
      `HTTP error ${response.status}: ${response.statusText}`;

    throw new ApiError(
      message,
      response.status,
      errorData.error,
      errorData.data,
    );
  }

  /*
   * Successful 204 responses deliberately have
   * no response body.
   */
  if (response.status === 204) {
    return undefined as T;
  }

  /*
   * Some successful endpoints may theoretically
   * return an empty body even when they are not
   * 204. Avoid attempting JSON parsing when no
   * content exists.
   */
  const contentLength = response.headers.get("content-length");

  if (contentLength === "0") {
    return undefined as T;
  }

  const text = await response.text();

  if (!text) {
    return undefined as T;
  }

  let json: any;

  try {
    json = JSON.parse(text);
  } catch {
    throw new ApiError(
      "Server returned an invalid JSON response.",
      response.status,
    );
  }

  /*
   * DevForge endpoints commonly return:
   *
   * { data: ... }
   *
   * Authentication endpoints return their
   * result directly.
   */
  return (
    json?.data !== undefined
      ? json.data
      : json
  ) as T;
}