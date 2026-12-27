import { auth } from "@/auth";
import { isAllowedGithubLogin } from "@/lib/auth-utils";
import { NextResponse } from "next/server";

/**
 * Route protection for every page and every API route.
 *
 * - `/api/auth/*` is left open so the GitHub OAuth flow can complete.
 * - `/login` and `/unauthorized` are the only public pages.
 * - Unauthenticated (or non-allow-listed) requests:
 *     - pages  → redirect to `/login`
 *     - `/api/*` → `401 Unauthorized` JSON
 * - Authenticated + allow-listed users visiting `/login` or `/unauthorized`
 *   are sent back to the vault (`/`).
 *
 * Note: route handlers additionally call `requireVaultAuth()` (which calls
 * `auth()` and checks ALLOWED_GITHUB_USERNAME again) so the API never relies on
 * middleware alone. Next.js 16 still supports `middleware.ts`; it is an alias
 * for the newer `proxy.ts` convention.
 */
export default auth((req) => {
  const { nextUrl } = req;
  const { pathname } = nextUrl;

  // Auth.js endpoints (csrf, providers, signin, callback, session, signout).
  if (pathname === "/api/auth" || pathname.startsWith("/api/auth/")) {
    return NextResponse.next();
  }

  // Per-note PWA manifests are fetched by the browser's installability checks
  // without credentials. The route only echoes a title derived from the path
  // it was given (no vault data); the note page itself stays protected.
  if (pathname === "/api/manifest") {
    return NextResponse.next();
  }

  const isAuthenticated = Boolean(req.auth?.user);
  const isAllowed = isAuthenticated && isAllowedGithubLogin(req.auth?.user?.githubLogin);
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
    const loginUrl = new URL("/login", nextUrl);
    return NextResponse.redirect(loginUrl);
  }

  if (pathname === "/login" || pathname === "/unauthorized") {
    return NextResponse.redirect(new URL("/", nextUrl));
  }

  return NextResponse.next();
});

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
