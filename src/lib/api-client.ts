/** Error thrown by the small browser-side API client, carrying the HTTP status. */
export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

let redirectingToLogin = false;

/**
 * A vault API returned 401: the session is missing, expired, or its GitHub
 * authorization was revoked. The server has already cleared the dead session
 * cookie, so a full navigation to /login lands on the sign-in screen with an
 * explanation instead of leaving the workspace stuck on errors.
 */
function redirectToLoginForExpiredSession(): void {
  if (typeof window === "undefined" || redirectingToLogin) return;
  const { pathname } = window.location;
  if (pathname === "/login" || pathname === "/unauthorized") return;
  redirectingToLogin = true;
  window.location.replace("/login?error=SessionExpired");
}

interface HttpResult {
  response: Response;
  payload: unknown;
}

async function readHttpResult(response: Response): Promise<HttpResult> {
  let payload: unknown = null;
  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
  }
  return { response, payload };
}

function payloadField(payload: unknown, field: "error" | "code"): string | undefined {
  if (typeof payload !== "object" || payload === null) return undefined;
  const value = (payload as Record<string, unknown>)[field];
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function apiErrorFromHttp({ response, payload }: HttpResult): ApiError {
  const message =
    payloadField(payload, "error") ??
    (response.status === 401
      ? "Your session has expired. Sign in with GitHub again."
      : `Request failed (${response.status}). Please try again.`);
  return new ApiError(message, response.status, payloadField(payload, "code"));
}

/** Single-flight refresh inside this page; navigator.locks serialises tabs. */
let refreshInFlight: Promise<void> | null = null;

async function requestGithubRefresh(): Promise<void> {
  let response: Response;
  try {
    response = await fetch("/api/auth/refresh", {
      method: "POST",
      cache: "no-store",
      credentials: "same-origin",
      headers: { Accept: "application/json" },
    });
  } catch {
    throw new ApiError(
      "Network error — could not reach the vault server to refresh your GitHub session. Check your connection and try again.",
      0,
      "NETWORK",
    );
  }
  const result = await readHttpResult(response);
  if (!result.response.ok) throw apiErrorFromHttp(result);
}

async function refreshGithubSession(): Promise<void> {
  const run = async (): Promise<void> => {
    if (!refreshInFlight) {
      refreshInFlight = requestGithubRefresh().finally(() => {
        refreshInFlight = null;
      });
    }
    return refreshInFlight;
  };

  if (typeof navigator !== "undefined" && "locks" in navigator && navigator.locks) {
    // Serialise across tabs so only one tab presents the rotating refresh
    // token to GitHub. A waiting tab then sees the fresh cookie and the
    // refresh endpoint answers `refreshed: false` immediately.
    await navigator.locks.request("obsidian-web-github-refresh", run);
    return;
  }
  await run();
}

/**
 * `fetch` wrapper for the vault API routes. Parses JSON, turns non-2xx
 * responses into `ApiError` with the server's safe message and never caches.
 *
 * When an expiring GitHub OAuth access token needs renewal, data routes
 * answer `401 REFRESH_REQUIRED` without touching the session cookie. This
 * wrapper refreshes the token once via `/api/auth/refresh` and transparently
 * retries the original request, so page loads keep working after GitHub's
 * short-lived access token expires.
 */
export async function apiFetch<T>(input: string, init?: RequestInit): Promise<T> {
  const send = async (): Promise<HttpResult> => {
    let response: Response;
    try {
      response = await fetch(input, {
        cache: "no-store",
        credentials: "same-origin",
        ...init,
        headers: {
          Accept: "application/json",
          ...(init?.body ? { "Content-Type": "application/json" } : {}),
          ...(init?.headers ?? {}),
        },
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") throw error;
      throw new ApiError(
        "Network error — could not reach the vault server. Check your connection and try again.",
        0,
        "NETWORK",
      );
    }
    return readHttpResult(response);
  };

  let result = await send();
  let error = result.response.ok ? null : apiErrorFromHttp(result);

  if (error?.status === 401 && error.code === "REFRESH_REQUIRED") {
    try {
      await refreshGithubSession();
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        redirectToLoginForExpiredSession();
      }
      throw caught;
    }
    // Retry once with the refreshed session cookie.
    result = await send();
    error = result.response.ok ? null : apiErrorFromHttp(result);
  }

  if (error) {
    if (error.status === 401) {
      redirectToLoginForExpiredSession();
    }
    throw error;
  }

  return result.payload as T;
}

/** Friendly message for an unknown thrown value. */
export function errorMessage(error: unknown, fallback = "Something went wrong."): string {
  if (error instanceof Error && error.message.trim()) return error.message;
  return fallback;
}
