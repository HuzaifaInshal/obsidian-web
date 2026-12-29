import { Octokit } from "@octokit/rest";
import { encode, getToken, type JWT } from "next-auth/jwt";
import type { NextRequest } from "next/server";
import { auth } from "@/auth";
import { isAllowedGithubLogin } from "@/lib/auth-utils";
import { SESSION_MAX_AGE_SECONDS } from "@/lib/constants";
import { refreshGithubToken, type RefreshGithubTokenOutcome } from "@/lib/server/github-token";
import { clearSessionCookies, jsonError } from "@/lib/server/http";

export type VaultAuthResult =
  | {
      ok: true;
      login: string;
      accessToken: string;
      octokit: Octokit;
    }
  | { ok: false; response: ReturnType<typeof jsonError> };

/** Refresh the GitHub access token when it is this close to expiring. */
const REFRESH_SKEW_MS = 60_000;

interface ServerToken {
  token: JWT;
  secureCookie: boolean;
  login: string;
  accessToken: string;
  refreshToken: string | null;
  expiresAt: number | null;
}

function sessionCookieName(secureCookie: boolean): string {
  return `${secureCookie ? "__Secure-" : ""}authjs.session-token`;
}

/**
 * Decode the encrypted Auth.js JWT from the request cookies without going
 * through the `/api/auth/session` action. Returns the cookie flavour so a
 * refreshed JWT can be written back under the same name (the cookie name is
 * also the JWT encryption salt).
 */
async function readServerToken(
  req: NextRequest,
  secret: string,
): Promise<{ token: JWT | null; secureCookie: boolean }> {
  const preferredSecure = req.nextUrl.protocol === "https:";
  let secureCookie = preferredSecure;
  let token = await getToken({ req, secret, secureCookie });
  if (!token) {
    secureCookie = !preferredSecure;
    // Fall back to the other cookie flavour in case the proxy protocol differs
    // from the one Auth.js used when it issued the cookie.
    token = await getToken({ req, secret, secureCookie });
  }
  return { token, secureCookie };
}

function extractServerToken(token: JWT | null, secret: string, secureCookie: boolean): ServerToken | null {
  const login = typeof token?.githubLogin === "string" ? token.githubLogin : null;
  const accessToken = typeof token?.accessToken === "string" ? token.accessToken : null;
  if (!token || !login || !accessToken || !isAllowedGithubLogin(login)) return null;
  const refreshToken =
    typeof token.refreshToken === "string" && token.refreshToken.length > 0
      ? token.refreshToken
      : null;
  const expiresAt =
    typeof token.accessTokenExpiresAt === "number" && Number.isFinite(token.accessTokenExpiresAt)
      ? token.accessTokenExpiresAt
      : null;
  void secret;
  return { token, secureCookie, login, accessToken, refreshToken, expiresAt };
}

/** True when the error reason is worth retrying without dropping the session. */
function isTransientRefreshFailure(reason: string): boolean {
  return (
    reason === "timeout" ||
    reason === "network_error" ||
    reason === "http_429" ||
    /^http_5\d\d$/.test(reason)
  );
}

function expiredSessionResponse(): ReturnType<typeof jsonError> {
  return jsonError(
    "Your GitHub authorization has expired and could not be refreshed. Sign in with GitHub again to reconnect your vault.",
    401,
    "SESSION_EXPIRED",
  );
}

/**
 * Server-side guard used by every vault API route handler.
 *
 * 1. Calls `auth()` to read the server session and validates that the session
 *    user is ALLOWED_GITHUB_USERNAME.
 * 2. Reads the encrypted Auth.js JWT via `getToken` to obtain the GitHub
 *    `access_token` (which is never put on the client-visible session).
 * 3. If the token came with an expiry (GitHub OAuth apps that issue expiring
 *    user tokens) and it is about to expire, returns a non-destructive
 *    `401 REFRESH_REQUIRED`. The browser's API client then calls
 *    `/api/auth/refresh` once (serialised across tabs) and retries the
 *    original request with the refreshed cookie. Keeping refresh out of the
 *    individual data routes avoids parallel requests racing to rotate the same
 *    one-time GitHub refresh token (which used to look like an expired
 *    authorization after GitHub's 8-hour access token lifetime).
 * 4. Returns an Octokit client bound to the access token.
 */
export async function requireVaultAuth(req: NextRequest): Promise<VaultAuthResult> {
  const session = await auth();
  const login = session?.user?.githubLogin;
  if (!session?.user || !isAllowedGithubLogin(login)) {
    return { ok: false, response: jsonError("Unauthorized", 401, "UNAUTHORIZED") };
  }

  const secret = process.env.AUTH_SECRET;
  if (!secret) {
    return {
      ok: false,
      response: jsonError("Server auth secret is not configured.", 500, "CONFIG"),
    };
  }

  const { token, secureCookie } = await readServerToken(req, secret);
  const serverToken = extractServerToken(token, secret, secureCookie);

  if (!serverToken) {
    await clearSessionCookies();
    return {
      ok: false,
      response: jsonError(
        "Your session has expired or has no GitHub access token. Please sign in again.",
        401,
        "SESSION_EXPIRED",
      ),
    };
  }

  const { accessToken, refreshToken, expiresAt } = serverToken;
  const now = Date.now();
  const refreshDue = expiresAt !== null && now >= expiresAt - REFRESH_SKEW_MS;

  if (refreshDue) {
    if (refreshToken) {
      // Non-destructive: let the client coordinate a single refresh call.
      return {
        ok: false,
        response: jsonError(
          "Your GitHub authorization needs to be refreshed.",
          401,
          "REFRESH_REQUIRED",
        ),
      };
    }
    if (now >= (expiresAt ?? 0)) {
      await clearSessionCookies();
      return { ok: false, response: expiredSessionResponse() };
    }
    // Within the skew window and no refresh token is available: keep using the
    // token while GitHub still accepts it.
  }

  return {
    ok: true,
    login: serverToken.login,
    accessToken,
    octokit: new Octokit({
      auth: accessToken,
      userAgent: "obsidian-web-vault",
    }),
  };
}

export type RefreshVaultSessionResult =
  | {
      ok: true;
      refreshed: boolean;
      cookie?: {
        name: string;
        value: string;
        options: {
          httpOnly: true;
          sameSite: "lax";
          path: string;
          secure: boolean;
          maxAge: number;
        };
      };
    }
  | { ok: false; response: ReturnType<typeof jsonError> };

/**
 * POST /api/auth/refresh handler logic.
 *
 * Exchanges the stored GitHub refresh token for a fresh access token (and the
 * rotated refresh token), re-encrypts the Auth.js session JWT and returns the
 * cookie payload for the route to set on its response. Never handles parallel
 * browser requests here — the client serialises refresh calls; single-flight
 * deduplication in `github-token.ts` covers parallel server instances in the
 * same process.
 */
export async function refreshVaultSession(req: NextRequest): Promise<RefreshVaultSessionResult> {
  const secret = process.env.AUTH_SECRET;
  if (!secret) {
    return {
      ok: false,
      response: jsonError("Server auth secret is not configured.", 500, "CONFIG"),
    };
  }

  const { token, secureCookie } = await readServerToken(req, secret);
  const serverToken = extractServerToken(token, secret, secureCookie);
  if (!serverToken) {
    await clearSessionCookies();
    return {
      ok: false,
      response: jsonError(
        "Your session has expired. Sign in with GitHub again.",
        401,
        "SESSION_EXPIRED",
      ),
    };
  }

  const { refreshToken, expiresAt, token: jwt } = serverToken;
  const now = Date.now();

  if (!refreshToken) {
    if (expiresAt !== null && now >= expiresAt - REFRESH_SKEW_MS) {
      await clearSessionCookies();
      return { ok: false, response: expiredSessionResponse() };
    }
    // Non-expiring token (or not yet due): nothing to refresh.
    return { ok: true, refreshed: false };
  }

  // A sibling tab may already have refreshed and stored a newer cookie.
  if (expiresAt !== null && now < expiresAt - REFRESH_SKEW_MS) {
    return { ok: true, refreshed: false };
  }

  const outcome: RefreshGithubTokenOutcome = await refreshGithubToken(refreshToken);
  if (!outcome.ok) {
    if (isTransientRefreshFailure(outcome.reason)) {
      return {
        ok: false,
        response: jsonError(
          "Could not reach GitHub to refresh your authorization. Check your connection and try again.",
          503,
          "REFRESH_UNAVAILABLE",
        ),
      };
    }
    console.warn(
      "[obsidian-web] GitHub refresh token was rejected:",
      outcome.reason.slice(0, 80),
    );
    await clearSessionCookies();
    return { ok: false, response: expiredSessionResponse() };
  }

  const refreshed = outcome.token;
  const nextToken: JWT = {
    ...jwt,
    accessToken: refreshed.accessToken,
    refreshToken: refreshed.refreshToken ?? refreshToken,
    githubLogin: serverToken.login,
    ...(refreshed.accessTokenExpiresAt !== undefined
      ? { accessTokenExpiresAt: refreshed.accessTokenExpiresAt }
      : {}),
  };
  if (refreshed.accessTokenExpiresAt === undefined) {
    delete nextToken.accessTokenExpiresAt;
  }

  const cookieName = sessionCookieName(secureCookie);
  const serialized = await encode({
    token: nextToken,
    secret,
    salt: cookieName,
    maxAge: SESSION_MAX_AGE_SECONDS,
  });

  return {
    ok: true,
    refreshed: true,
    cookie: {
      name: cookieName,
      value: serialized,
      options: {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        secure: secureCookie,
        maxAge: SESSION_MAX_AGE_SECONDS,
      },
    },
  };
}
