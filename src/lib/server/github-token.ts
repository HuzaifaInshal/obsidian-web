/**
 * Server-only helpers for refreshing expiring GitHub OAuth user tokens.
 *
 * GitHub OAuth apps can be configured to issue expiring user access tokens
 * (8 hours) together with a refresh token. Auth.js stores both inside the
 * encrypted session JWT; this module exchanges the refresh token for a new
 * access token (and a rotated refresh token) when the access token is about
 * to expire. Nothing here is ever sent to the browser except the re-encrypted
 * session cookie.
 */
const DEFAULT_TOKEN_ENDPOINT = "https://github.com/login/oauth/access_token";
const REFRESH_TIMEOUT_MS = 10_000;

export interface RefreshedGithubToken {
  accessToken: string;
  refreshToken?: string;
  accessTokenExpiresAt?: number;
}

export type RefreshGithubTokenOutcome =
  | { ok: true; token: RefreshedGithubToken }
  | { ok: false; reason: string };

/**
 * Concurrent requests carrying the same (about to expire) access token are
 * deduplicated so only one refresh call is made: GitHub rotates refresh
 * tokens and invalidates the previous refresh token after the first use.
 * The map lives in server memory only and is keyed by the refresh token.
 */
const inFlightRefreshes = new Map<string, Promise<RefreshGithubTokenOutcome>>();

/**
 * Successful refreshes are remembered briefly keyed by the OLD refresh token.
 * Parallel API calls (for example tree + file on page load) often arrive with
 * the same stale session cookie before the browser has stored the refreshed
 * cookie; the later requests reuse this result instead of presenting the
 * already-rotated refresh token to GitHub (which would fail and look like an
 * expired session).
 */
const RECENT_REFRESH_TTL_MS = 60_000;
const MAX_RECENT_REFRESHES = 200;
const recentRefreshes = new Map<string, { outcome: RefreshGithubTokenOutcome; expiresAt: number }>();

function readRecentRefresh(refreshToken: string): RefreshGithubTokenOutcome | null {
  const cached = recentRefreshes.get(refreshToken);
  if (!cached) return null;
  if (cached.expiresAt <= Date.now()) {
    recentRefreshes.delete(refreshToken);
    return null;
  }
  return cached.outcome;
}

function rememberRefresh(refreshToken: string, outcome: RefreshGithubTokenOutcome): void {
  const now = Date.now();
  if (recentRefreshes.size >= MAX_RECENT_REFRESHES) {
    for (const [key, entry] of recentRefreshes) {
      if (entry.expiresAt <= now) recentRefreshes.delete(key);
    }
    if (recentRefreshes.size >= MAX_RECENT_REFRESHES) {
      const oldest = recentRefreshes.keys().next().value;
      if (oldest !== undefined) recentRefreshes.delete(oldest);
    }
  }
  recentRefreshes.set(refreshToken, {
    outcome,
    expiresAt: now + RECENT_REFRESH_TTL_MS,
  });
}

/** Exchange a GitHub refresh token for a fresh access token. Never throws. */
export function refreshGithubToken(refreshToken: string): Promise<RefreshGithubTokenOutcome> {
  const existing = inFlightRefreshes.get(refreshToken);
  if (existing) return existing;

  const recent = readRecentRefresh(refreshToken);
  if (recent) return Promise.resolve(recent);

  const pending = requestRefresh(refreshToken)
    .then((outcome) => {
      if (outcome.ok) rememberRefresh(refreshToken, outcome);
      return outcome;
    })
    .finally(() => {
      inFlightRefreshes.delete(refreshToken);
    });
  inFlightRefreshes.set(refreshToken, pending);
  return pending;
}

async function requestRefresh(refreshToken: string): Promise<RefreshGithubTokenOutcome> {
  const clientId = process.env.AUTH_GITHUB_ID;
  const clientSecret = process.env.AUTH_GITHUB_SECRET;
  if (!clientId || !clientSecret) {
    return { ok: false, reason: "missing_client_credentials" };
  }

  // Optional override (useful for tests / proxies); defaults to GitHub.
  const endpoint = process.env.GITHUB_OAUTH_TOKEN_ENDPOINT || DEFAULT_TOKEN_ENDPOINT;

  let response: Response;
  try {
    const body = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: "refresh_token",
      refresh_token: refreshToken,
    });
    response = await fetch(endpoint, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body,
      cache: "no-store",
      signal: AbortSignal.timeout(REFRESH_TIMEOUT_MS),
    });
  } catch (error) {
    const reason =
      error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")
        ? "timeout"
        : "network_error";
    return { ok: false, reason };
  }

  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    return { ok: false, reason: `http_${response.status}` };
  }
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    return { ok: false, reason: "invalid_response" };
  }

  const record = payload as Record<string, unknown>;
  if (typeof record.access_token !== "string" || record.access_token.length === 0) {
    const error = typeof record.error === "string" && record.error ? record.error : "invalid_response";
    return { ok: false, reason: error };
  }

  const expiresIn = Number(record.expires_in);
  const token: RefreshedGithubToken = {
    accessToken: record.access_token,
    ...(typeof record.refresh_token === "string" && record.refresh_token.length > 0
      ? { refreshToken: record.refresh_token }
      : {}),
    ...(Number.isFinite(expiresIn) && expiresIn > 0
      ? { accessTokenExpiresAt: Date.now() + expiresIn * 1000 }
      : {}),
  };
  return { ok: true, token };
}
