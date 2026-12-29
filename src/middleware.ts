import { getToken, type JWT } from "next-auth/jwt";
import { NextResponse, type NextRequest } from "next/server";
import { isAllowedGithubLogin } from "@/lib/auth-utils";

/**
 * Read the Auth.js JWT directly instead of going through the `auth()` wrapper.
 *
 * The `auth()` wrapper calls Auth.js's `/api/auth/session` action internally,
 * and that action always re-encodes and re-issues the session cookie from the
 * request's (possibly stale) JWT. When a route handler has just refreshed an
 * expiring GitHub token and written a new cookie, middleware re-issuing the old
 * cookie could clobber the refreshed session. Verifying the JWT with
 * `getToken()` keeps middleware read-only: it never sets cookies, so refreshed
 * sessions persist reliably.
 */
async function readSessionToken(req: NextRequest): Promise<JWT | null> {
  const secret = process.env.AUTH_SECRET;
  if (!secret) return null;

  const secureCookie = req.nextUrl.protocol === "https:";
  try {
    const token = await getToken({ req, secret, secureCookie });
    if (token) return token;
    // Behind some proxies the Next.js request protocol and the Auth.js cookie
    // flavour can differ; fall back to the other cookie name.
    return await getToken({ req, secret, secureCookie: !secureCookie });
  } catch {
    // Malformed / undecryptable cookie: treat as unauthenticated.
    return null;
  }
}

/**
 * Route protection for every page and every API route.
 *
 * - `/api/auth/*` is left open so the GitHub OAuth flow (and our refresh
 *   endpoint) can complete; those handlers validate the session themselves.
 * - `/login` and `/unauthorized` are the only public pages.
 * - Unauthenticated (or non-allow-listed) requests:
 *     - pages  → redirect to `/login`
 *     - `/api/*` → `401 Unauthorized` JSON
 * - Authenticated + allow-listed users visiting `/login` or `/unauthorized`
 *   are sent back to the vault (`/`).
 *
 * Route handlers additionally call `requireVaultAuth()` (which calls `auth()`
 * and checks ALLOWED_GITHUB_USERNAME again) so the API never relies on
 * middleware alone.
 */
export default async function middleware(req: NextRequest): Promise<NextResponse> {
  const { nextUrl } = req;
  const { pathname } = nextUrl;

  // Auth.js endpoints (csrf, providers, signin, callback, session, signout)
  // plus our token-refresh endpoint.
  if (pathname === "/api/auth" || pathname.startsWith("/api/auth/")) {
    return NextResponse.next();
  }

  // Per-note PWA manifests are fetched by the browser's installability checks
  // without credentials. The route only echoes a title derived from the path
  // it was given (no vault data); the note page itself stays protected.
  if (pathname === "/api/manifest") {
    return NextResponse.next();
  }

  const token = await readSessionToken(req);
  const login = typeof token?.githubLogin === "string" ? token.githubLogin : null;
  const isAllowed = Boolean(token) && isAllowedGithubLogin(login);
  const isApi = pathname === "/api" || pathname.startsWith("/api/");

  if (!isAllowed) {
    if (isApi) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401, headers: { "Cache-Control": "no-store" } },
      );
    }
    if (pathname === "/login" || pathname === "/unauthorized") {
      return NextResponse.next();
    }
    return NextResponse.redirect(new URL("/login", nextUrl));
  }

  if (pathname === "/login" || pathname === "/unauthorized") {
    return NextResponse.redirect(new URL("/", nextUrl));
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    /*
     * Run on every request except Next.js internals and public PWA assets
     * (service worker, manifests, offline page, favicon and images). API
     * routes, pages and server actions are all covered.
     */
    "/((?!_next/|sw\\.js$|manifest\\.webmanifest$|offline\\.html$|favicon\\.ico$|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|txt|xml)$).*)",
  ],
};
