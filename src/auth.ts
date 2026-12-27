import NextAuth, { type NextAuthConfig } from "next-auth";
import GitHub from "next-auth/providers/github";
import { isAllowedGithubLogin } from "@/lib/auth-utils";
import { SESSION_MAX_AGE_SECONDS } from "@/lib/constants";

/**
 * Auth.js (next-auth v5) configuration.
 *
 * - GitHub OAuth with the `repo` scope so the session can read and commit to a
 *   private vault repository.
 * - Only ALLOWED_GITHUB_USERNAME is allowed through `signIn`; everybody else
 *   gets `false` (AccessDenied) and Auth.js redirects to pages.error =
 *   `/unauthorized`.
 * - `account.access_token` is persisted inside Auth.js's encrypted, HttpOnly
 *   JWT cookie by the `jwt` callback. It is deliberately NOT copied onto the
 *   session object, so `/api/auth/session` and client components never see it.
 *   Route handlers read it server-side from the JWT (see src/lib/server/auth.ts).
 */
const authConfig = {
  trustHost: true,
  secret: process.env.AUTH_SECRET,
  session: {
    strategy: "jwt",
    maxAge: SESSION_MAX_AGE_SECONDS,
  },
  pages: {
    signIn: "/login",
    error: "/unauthorized",
  },
  providers: [
    GitHub({
      clientId: process.env.AUTH_GITHUB_ID,
      clientSecret: process.env.AUTH_GITHUB_SECRET,
      authorization: {
        params: {
          // `repo` grants read/write access to private repositories (the vault).
          scope: "repo read:user",
        },
      },
    }),
  ],
  callbacks: {
    async signIn({ profile, account }) {
      if (account?.provider !== "github") return false;
      const rawLogin = (profile as { login?: unknown } | null | undefined)?.login;
      const login = typeof rawLogin === "string" ? rawLogin : null;
      // Strict allow-list: reject everyone who is not ALLOWED_GITHUB_USERNAME.
      // Returning false raises AccessDenied, and pages.error sends them to
      // /unauthorized.
      return isAllowedGithubLogin(login);
    },

    async jwt({ token, account, profile }) {
      if (account?.provider === "github") {
        if (typeof account.access_token === "string" && account.access_token.length > 0) {
          // Stored inside Auth.js's encrypted JWE session cookie (HttpOnly).
          token.accessToken = account.access_token;
        }
        // Present when the GitHub OAuth app issues expiring user tokens. The
        // refresh token stays in the encrypted server JWT and is only used
        // server-side (see src/lib/server/github-token.ts).
        if (typeof account.refresh_token === "string" && account.refresh_token.length > 0) {
          token.refreshToken = account.refresh_token;
        } else {
          delete token.refreshToken;
        }
        // GitHub sends `expires_in` for expiring tokens; Auth.js converts it
        // to `expires_at` (seconds since the epoch).
        if (typeof account.expires_at === "number" && Number.isFinite(account.expires_at)) {
          token.accessTokenExpiresAt = account.expires_at * 1000;
        } else {
          delete token.accessTokenExpiresAt;
        }
        const login = (profile as { login?: unknown } | null | undefined)?.login;
        if (typeof login === "string" && login.length > 0) {
          token.githubLogin = login;
        }
      }
      return token;
    },

    async session({ session, token }) {
      if (session.user) {
        session.user.githubLogin =
          typeof token.githubLogin === "string" ? token.githubLogin : undefined;
      }
      // Never copy token.accessToken onto the session returned to the browser.
      return session;
    },
  },
} satisfies NextAuthConfig;

export const { handlers, auth, signIn, signOut } = NextAuth(authConfig);
