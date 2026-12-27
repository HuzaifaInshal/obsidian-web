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

/**
 * `fetch` wrapper for the vault API routes. Parses JSON, turns non-2xx
 * responses into `ApiError` with the server's safe message and never caches.
 */
export async function apiFetch<T>(input: string, init?: RequestInit): Promise<T> {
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

  let payload: unknown = null;
  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    const message =
      typeof payload === "object" &&
      payload !== null &&
      typeof (payload as { error?: unknown }).error === "string"
        ? (payload as { error: string }).error
        : response.status === 401
          ? "Your session has expired. Sign in with GitHub again."
          : `Request failed (${response.status}). Please try again.`;
    const code =
      typeof payload === "object" &&
      payload !== null &&
      typeof (payload as { code?: unknown }).code === "string"
        ? (payload as { code: string }).code
        : undefined;
    if (response.status === 401) {
      redirectToLoginForExpiredSession();
    }
    throw new ApiError(message, response.status, code);
  }

  return payload as T;
}

/** Friendly message for an unknown thrown value. */
export function errorMessage(error: unknown, fallback = "Something went wrong."): string {
  if (error instanceof Error && error.message.trim()) return error.message;
  return fallback;
}
