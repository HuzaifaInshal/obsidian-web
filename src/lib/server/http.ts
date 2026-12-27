import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { VaultConfigurationError } from "@/lib/server/config";

/** Error with an explicit HTTP status and safe, user-facing message. */
export class HttpError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.code = code;
  }
}

export function jsonOk<T>(data: T, init?: ResponseInit): NextResponse {
  const response = NextResponse.json(data, init);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export function jsonError(
  message: string,
  status: number,
  code?: string,
  headers?: Record<string, string>,
): NextResponse {
  const response = NextResponse.json(
    { error: message, ...(code ? { code } : {}) },
    { status, headers },
  );
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export function getErrorStatus(error: unknown): number | undefined {
  if (typeof error === "object" && error !== null && "status" in error) {
    const status = (error as { status?: unknown }).status;
    if (typeof status === "number") return status;
  }
  return undefined;
}

const SESSION_COOKIE_NAME = /^(?:__Secure-)?authjs\.session-token(?:\.\d+)?$/;

/**
 * Expire the Auth.js session cookie(s) present on the current request.
 *
 * Called from Route Handlers when the stored session can no longer be used
 * (GitHub rejected the token, or the JWT has no usable access token), so the
 * browser drops the dead session and `/login` is reachable again. Uses the
 * route handler cookie jar, which adds Set-Cookie headers to the response.
 */
export async function clearSessionCookies(): Promise<void> {
  try {
    const jar = await cookies();
    for (const { name } of jar.getAll()) {
      if (!SESSION_COOKIE_NAME.test(name)) continue;
      jar.set(name, "", {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        secure: name.startsWith("__Secure-"),
        maxAge: 0,
      });
    }
  } catch {
    // Not inside a request scope (should not happen for route handlers).
  }
}

function isRateLimited(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const response = (error as { response?: { headers?: Record<string, string | undefined> } })
    .response;
  const remaining = response?.headers?.["x-ratelimit-remaining"];
  if (remaining === "0") return true;
  const message = error instanceof Error ? error.message.toLowerCase() : "";
  return message.includes("rate limit");
}

/**
 * Translate errors (including Octokit RequestErrors) into safe JSON responses.
 * Never forwards tokens or raw upstream bodies to the client.
 */
export async function routeErrorResponse(
  error: unknown,
  fallbackMessage?: string,
): Promise<NextResponse> {
  if (error instanceof HttpError) {
    return jsonError(error.message, error.status, error.code);
  }

  if (error instanceof VaultConfigurationError) {
    return jsonError(error.message, 500, "CONFIG");
  }

  const status = getErrorStatus(error);

  if (status === 401) {
    // The stored GitHub OAuth token is no longer valid (expired, revoked, or
    // issued for a different OAuth app). Drop the dead session so the user can
    // sign in again instead of being stuck with a session that always fails.
    await clearSessionCookies();
    const upstream = error instanceof Error ? error.message : "";
    console.warn(
      "[obsidian-web] GitHub rejected the stored OAuth token (401 Bad credentials). Clearing the session.",
      upstream.slice(0, 160),
    );
    return jsonError(
      "Your GitHub authorization expired or was revoked. Sign in with GitHub again to reconnect your vault.",
      401,
      "GITHUB_AUTH",
    );
  }
  if (status === 403 || status === 429) {
    if (status === 429 || isRateLimited(error)) {
      return jsonError(
        "GitHub API rate limit reached. Wait a little while and try again.",
        429,
        "RATE_LIMIT",
      );
    }
    return jsonError(
      "GitHub denied access (403). Make sure your GitHub account can access the private vault repository and that the OAuth app has the 'repo' scope.",
      403,
      "GITHUB_FORBIDDEN",
    );
  }
  if (status === 404) {
    return jsonError(
      "Not found in the vault repository. Check GITHUB_OWNER, GITHUB_REPO, GITHUB_BRANCH and the file path.",
      404,
      "NOT_FOUND",
    );
  }
  if (status === 409 || status === 422) {
    const upstream = error instanceof Error ? error.message : "";
    if (/empty/i.test(upstream)) {
      return jsonError(
        "The vault repository is empty or the branch has no commits yet. Push an initial commit (for example a README.md) to the configured branch.",
        409,
        "EMPTY_REPO",
      );
    }
    if (status === 422 && /sha/i.test(upstream)) {
      return jsonError(
        "GitHub rejected the save because the file changed remotely or already exists. Refresh the vault and try again.",
        409,
        "CONFLICT",
      );
    }
    return jsonError(
      "The repository state changed on GitHub. Refresh the vault and try again.",
      409,
      "CONFLICT",
    );
  }
  if (status === 413) {
    return jsonError("The file is too large for the GitHub Contents API (1 MB limit).", 413, "TOO_LARGE");
  }
  if (status === 451) {
    return jsonError("GitHub blocked this request for legal reasons (451).", 451, "UNAVAILABLE");
  }

  // Log only a short, safe description; never log full request/response objects.
  console.error(
    "[obsidian-web] Unhandled server error:",
    error instanceof Error ? `${error.name}: ${error.message}` : "unknown error",
  );
  return jsonError(
    fallbackMessage ?? "Something went wrong while talking to GitHub. Please try again.",
    502,
    "GITHUB_ERROR",
  );
}
