import { Octokit } from "@octokit/rest";
import { cookies } from "next/headers";
import { encode, getToken } from "next-auth/jwt";
import type { NextRequest } from "next/server";
import { auth } from "@/auth";
import { isAllowedGithubLogin } from "@/lib/auth-utils";
import { SESSION_MAX_AGE_SECONDS } from "@/lib/constants";
import { refreshGithubToken } from "@/lib/server/github-token";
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

function sessionCookieName(secureCookie: boolean): string {
  return `${secureCookie ? "__Secure-" : ""}authjs.session-token`;
}

/**
 * Server-side guard used by every vault API route handler.
 *
 * 1. Calls `auth()` to read the server session and validates that the session
 *    user is ALLOWED_GITHUB_USERNAME.
 * 2. Reads the encrypted Auth.js JWT via `getToken` to obtain the GitHub
 *    `access_token` (which is never put on the client-visible session).
 * 3. If the token came with an expiry (GitHub OAuth apps that issue expiring
 *    user tokens) and it is about to expire, refreshes it with the stored
 *    refresh token, re-encrypts the session JWT and sends it back as a cookie.
 * 4. Returns an Octokit client bound to the (possibly refreshed) token.
 *
 * A session whose token is missing, already expired and unrefreshable, is
 * cleared so the browser can sign in again. Any failure is a 401 — callers
 * simply return `result.response`.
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

  // Auth.js prefixes the session cookie with `__Secure-` when served over
  // HTTPS (production/Vercel) and uses the plain name over http (localhost).
  // Read whichever flavour this request actually carries and remember it, so
  // a refreshed session JWT is written back under the same name (the cookie
  // name is also the JWT salt).
  const preferredSecure = req.nextUrl.protocol === "https:";
  let secureCookie = preferredSecure;
  let token = await getToken({ req, secret, secureCookie });
  if (!token) {
    secureCookie = !preferredSecure;
    // Fall back to the other cookie flavour in case the proxy protocol differs
    // from the one Auth.js used when it issued the cookie.
    token = await getToken({ req, secret, secureCookie });
  }

  const accessToken = typeof token?.accessToken === "string" ? token.accessToken : null;
  const tokenLogin = typeof token?.githubLogin === "string" ? token.githubLogin : null;
  const refreshToken =
    typeof token?.refreshToken === "string" && token.refreshToken.length > 0
      ? token.refreshToken
      : null;
  const expiresAt =
    typeof token?.accessTokenExpiresAt === "number" &&
    Number.isFinite(token.accessTokenExpiresAt)
      ? token.accessTokenExpiresAt
      : null;

  if (!accessToken || !isAllowedGithubLogin(tokenLogin) || !token || !tokenLogin) {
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

  let activeAccessToken = accessToken;

  // Expiring OAuth tokens (GitHub's default for new OAuth apps): refresh when
  // the access token is within REFRESH_SKEW_MS of expiring.
  if (expiresAt !== null && Date.now() >= expiresAt - REFRESH_SKEW_MS) {
    const alreadyExpired = Date.now() >= expiresAt;
    const outcome = refreshToken ? await refreshGithubToken(refreshToken) : null;

    if (outcome?.ok) {
      const refreshed = outcome.token;
      activeAccessToken = refreshed.accessToken;
      const nextToken = {
        ...token,
        accessToken: refreshed.accessToken,
        refreshToken: refreshed.refreshToken ?? refreshToken,
        githubLogin: tokenLogin,
        ...(refreshed.accessTokenExpiresAt !== undefined
          ? { accessTokenExpiresAt: refreshed.accessTokenExpiresAt }
          : {}),
      };
      if (refreshed.accessTokenExpiresAt === undefined) {
        delete nextToken.accessTokenExpiresAt;
      }
      try {
        const cookieName = sessionCookieName(secureCookie);
        const serialized = await encode({
          token: nextToken,
          secret,
          salt: cookieName,
          maxAge: SESSION_MAX_AGE_SECONDS,
        });
        // Route Handler cookie jar: Set-Cookie is added to the response and is
        // emitted after the middleware's session cookie, so the refreshed
        // token replaces the stale one in the browser.
        const jar = await cookies();
        jar.set(cookieName, serialized, {
          httpOnly: true,
          sameSite: "lax",
          path: "/",
          secure: secureCookie,
          maxAge: SESSION_MAX_AGE_SECONDS,
        });
      } catch (error) {
        console.error(
          "[obsidian-web] Could not persist the refreshed session cookie:",
          error instanceof Error ? error.message : "unknown error",
        );
      }
    } else if (alreadyExpired) {
      // The token is unusable and could not be refreshed: drop the dead
      // session and ask the user to sign in again.
      console.warn(
        "[obsidian-web] GitHub access token expired and could not be refreshed:",
        outcome && !outcome.ok ? outcome.reason : "no_refresh_token",
      );
      await clearSessionCookies();
      return {
        ok: false,
        response: jsonError(
          "Your GitHub authorization has expired. Sign in with GitHub again to reconnect your vault.",
          401,
          "SESSION_EXPIRED",
        ),
      };
    }
    // Refresh failed but the old token has not expired yet: try the request
    // with it and let the next request attempt a refresh again.
  }

  return {
    ok: true,
    login: tokenLogin,
    accessToken: activeAccessToken,
    octokit: new Octokit({
      auth: activeAccessToken,
      userAgent: "obsidian-web-vault",
    }),
  };
}
