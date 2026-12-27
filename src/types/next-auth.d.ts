import type { DefaultSession } from "next-auth";

declare module "next-auth" {
  interface Session {
    user: {
      /** GitHub login of the authenticated user (not secret; safe for the UI). */
      githubLogin?: string;
    } & DefaultSession["user"];
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    /** GitHub OAuth access token. Server-side JWT only — never put on Session. */
    accessToken?: string;
    /** GitHub OAuth refresh token (only issued for expiring user tokens). Server-side only. */
    refreshToken?: string;
    /** Access-token expiry as Unix milliseconds (only set for expiring tokens). */
    accessTokenExpiresAt?: number;
    /** GitHub login captured from the OAuth profile. */
    githubLogin?: string;
  }
}
