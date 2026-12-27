import type { Metadata } from "next";
import { AlertTriangle, LogIn, LogOut } from "lucide-react";
import { signInWithGitHub, signOutFromVault } from "@/app/actions";
import { GitHubMark } from "@/components/icons/GitHubMark";
import { ObsidianMark } from "@/components/icons/ObsidianMark";

export const metadata: Metadata = {
  title: "Access denied",
};

/** Rejected GitHub accounts land here (Auth.js pages.error) and may retry or sign out. */
export default function UnauthorizedPage() {
  return (
    <main className="ow-auth-bg relative flex min-h-dvh flex-col items-center justify-center overflow-hidden px-4 py-10">
      <div
        className="pointer-events-none absolute left-1/2 top-[-240px] h-[440px] w-[600px] -translate-x-1/2 rounded-full bg-[#b91c1c]/10 blur-[120px]"
        aria-hidden="true"
      />

      <div className="relative z-10 w-full max-w-[440px]">
        <div className="flex flex-col items-center text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-[#3a2a2a] bg-gradient-to-b from-[#2c1f1f] to-[#1c1717] shadow-xl shadow-black/40">
            <AlertTriangle className="h-6 w-6 text-[#f59e0b]" />
          </div>
          <h1 className="mt-4 text-[22px] font-semibold tracking-tight text-[#f4f1f1]">
            Access denied
          </h1>
          <p className="mt-1.5 text-[13px] leading-relaxed text-[#a29b9b]">
            That GitHub account is not on this vault&apos;s allow-list.
          </p>
        </div>

        <section className="mt-6 rounded-2xl border border-[#303036] bg-[#1c1b21]/90 p-6 shadow-2xl shadow-black/45 backdrop-blur-sm">
          <div className="flex items-start gap-3 rounded-xl border border-[#4a3020] bg-[#241b16] px-3.5 py-3 text-[12.5px] leading-relaxed text-[#f0d5b8]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#f59e0b]" />
            <div>
              <p className="font-medium text-[#fbe3c8]">
                You are signed in with the wrong GitHub account.
              </p>
              <p className="mt-1 text-[#c7b199]">
                Only the GitHub username matching{" "}
                <code className="rounded bg-[#33261c] px-1 py-0.5 font-mono text-[11px] text-[#f3c58c]">
                  ALLOWED_GITHUB_USERNAME
                </code>{" "}
                (case-insensitive) may open this vault. If this is your
                deployment, check that variable and try again.
              </p>
            </div>
          </div>

          <div className="mt-5 space-y-2.5">
            <form action={signInWithGitHub}>
              <button
                type="submit"
                className="flex h-10 w-full items-center justify-center gap-2.5 rounded-lg border border-[#3d3d46] bg-[#f5f5f5] px-4 text-[13px] font-semibold text-[#161616] shadow-sm transition-colors hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8b5cf6] focus-visible:ring-offset-2 focus-visible:ring-offset-[#1c1b21]"
              >
                <GitHubMark className="h-[17px] w-[17px]" />
                <LogIn className="h-4 w-4" />
                Try another GitHub account
              </button>
            </form>

            <form action={signOutFromVault}>
              <button
                type="submit"
                className="ow-btn ow-btn-secondary h-10 w-full"
              >
                <LogOut className="h-4 w-4" />
                Sign out and return to login
              </button>
            </form>
          </div>

          <p className="mt-4 text-center text-[11px] leading-relaxed text-[#77737c]">
            If you believe this is a mistake, ask the vault owner to update the
            allow-listed username.
          </p>
        </section>

        <div className="mt-5 flex items-center justify-center gap-2 text-[11px] text-[#66636f]">
          <ObsidianMark className="h-4 w-4 opacity-70" />
          Obsidian Web · private GitHub vault
        </div>
      </div>
    </main>
  );
}
