"use server";

import { cookies } from "next/headers";
import { redirect, unstable_rethrow } from "next/navigation";
import { signIn, signOut } from "@/auth";

/** Starts the GitHub OAuth flow (scope: `repo read:user`) and lands on the vault. */
export async function signInWithGitHub(): Promise<void> {
  try {
    await signIn("github", { redirectTo: "/" });
  } catch (error) {
    // Let Next.js control flow (the OAuth redirect) pass through untouched.
    unstable_rethrow(error);
    // Configuration problem (for example a missing AUTH_GITHUB_ID or
    // AUTH_SECRET): show a readable message on the login page.
    console.error(
      "[obsidian-web] GitHub sign-in could not start:",
      error instanceof Error ? error.message : "unknown error",
    );
    redirect("/login?error=Configuration");
  }
}

/** Clears the encrypted Auth.js session cookie and returns to the login screen. */
export async function signOutFromVault(): Promise<void> {
  try {
    await signOut({ redirect: false });
  } catch (error) {
    // Never leave the user stuck on a page whose sign-out button errors: fall
    // back to expiring the Auth.js cookies directly (e.g. if the server secret
    // is missing or misconfigured) and still navigate to /login.
    console.error(
      "[obsidian-web] Sign-out could not clear the session through Auth.js:",
      error instanceof Error ? error.message : "unknown error",
    );
    try {
      const jar = await cookies();
      for (const { name } of jar.getAll()) {
        if (!/^(?:__Secure-)?authjs\.session-token(?:\.\d+)?$/.test(name)) continue;
        jar.set(name, "", {
          httpOnly: true,
          sameSite: "lax",
          path: "/",
          secure: name.startsWith("__Secure-"),
          maxAge: 0,
        });
      }
    } catch {
      // Ignore: the redirect below still returns the user to the login page.
    }
  }
  redirect("/login");
}
