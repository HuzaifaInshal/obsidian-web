import type { Metadata } from "next";
import { AlertTriangle, LockKeyhole, ShieldCheck } from "lucide-react";
import { signInWithGitHub } from "@/app/actions";
import { GitHubMark } from "@/components/icons/GitHubMark";
import { ObsidianMark } from "@/components/icons/ObsidianMark";

export const metadata: Metadata = {
  title: "Sign in",
};

interface LoginPageProps {
  searchParams: Promise<{ error?: string | string[] }>;
}

const ERROR_MESSAGES: Record<string, string> = {
  AccessDenied:
    "This GitHub account is not allowed to open this vault. Sign in with the allow-listed account instead.",
  OAuthSignin: "GitHub sign-in could not be started. Please try again.",
  OAuthCallback: "GitHub sign-in returned an unexpected response. Please try again.",
  OAuthAccountNotLinked:
    "That email is already linked to another sign-in method. Use the GitHub account directly.",
  Configuration:
    "Authentication is not configured correctly on the server. Check the Auth.js environment variables.",
  Verification: "The sign-in link is no longer valid. Please try again.",
  SessionExpired:
    "Your GitHub authorization expired or was revoked. Sign in with GitHub again to reconnect your vault.",
  Default: "Sign-in failed. Please try again.",
};

/** Public landing page: one-click GitHub OAuth via an Auth.js server action. */
export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  const rawError = Array.isArray(params.error) ? params.error[0] : params.error;
  const errorMessage = rawError
    ? (ERROR_MESSAGES[rawError] ?? ERROR_MESSAGES.Default ?? "Sign-in failed.")
    : null;

  return (
    <main className="ow-auth-bg relative flex min-h-dvh flex-col items-center justify-center overflow-hidden px-4 py-10">
      <div
        className="pointer-events-none absolute left-1/2 top-[-220px] h-[440px] w-[620px] -translate-x-1/2 rounded-full bg-[#7c3aed]/12 blur-[110px]"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute bottom-[-260px] right-[-140px] h-[460px] w-[460px] rounded-full bg-[#5b21b6]/12 blur-[120px]"
        aria-hidden="true"
      />

      <div className="relative z-10 w-full max-w-[420px]">
        <div className="flex flex-col items-center text-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-[#352d4f] bg-gradient-to-b from-[#272036] to-[#191720] shadow-2xl shadow-black/50">
            <ObsidianMark className="h-9 w-9" />
          </div>
          <h1 className="mt-4 text-[26px] font-semibold tracking-tight text-[#f3f1f8]">
            Obsidian Web
          </h1>
          <p className="mt-1.5 max-w-[340px] text-[13.5px] leading-relaxed text-[#9d9aa8]">
            Your Markdown vault, synced with a private GitHub repository.
          </p>
        </div>

        <section className="mt-7 rounded-2xl border border-[#2f2f36] bg-[#1c1b21]/90 p-6 shadow-2xl shadow-black/45 backdrop-blur-sm">
          <h2 className="text-[15px] font-semibold text-[#efefef]">
            Sign in to your vault
          </h2>
          <p className="mt-1.5 text-[12.5px] leading-relaxed text-[#95929e]">
            Continue with GitHub to unlock the workspace. Access is restricted
            to the single GitHub account configured for this deployment.
          </p>

          {errorMessage && (
            <div className="ow-error mt-4" role="alert">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          <form action={signInWithGitHub} className="mt-5">
            <button
              type="submit"
              className="group flex h-11 w-full items-center justify-center gap-2.5 rounded-lg border border-[#3d3d46] bg-[#f5f5f5] px-4 text-[13.5px] font-semibold text-[#161616] shadow-sm transition-all hover:bg-white hover:shadow-lg hover:shadow-black/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8b5cf6] focus-visible:ring-offset-2 focus-visible:ring-offset-[#1c1b21] active:scale-[0.995]"
            >
              <GitHubMark className="h-[18px] w-[18px]" />
              Continue with GitHub
            </button>
          </form>

          <div className="mt-5 flex items-start gap-2.5 rounded-lg border border-[#342d4a] bg-[#221e2e]/80 px-3 py-2.5 text-[11.5px] leading-relaxed text-[#a9a3ba]">
            <LockKeyhole className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#a78bfa]" />
            <span>
              Requests the GitHub{" "}
              <code className="rounded bg-[#2c2640] px-1 py-0.5 font-mono text-[10.5px] text-[#c4b5fd]">
                repo
              </code>{" "}
              and{" "}
              <code className="rounded bg-[#2c2640] px-1 py-0.5 font-mono text-[10.5px] text-[#c4b5fd]">
                read:user
              </code>{" "}
              scopes. Your token stays in an encrypted, HttpOnly server session
              cookie and is never sent to the browser UI.
            </span>
          </div>

          <div className="mt-4 flex items-start gap-2.5 text-[11.5px] leading-relaxed text-[#88858f]">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#67d99b]" />
            <span>
              <span className="text-[#b9b6c2]">.mdenc</span> notes are encrypted
              and decrypted entirely in your browser with AES-256-GCM. Passwords
              never reach the server.
            </span>
          </div>
        </section>

        <p className="mt-5 text-center text-[11px] leading-relaxed text-[#66636f]">
          Not the vault owner? Only the configured GitHub username is allowed in.
        </p>
      </div>
    </main>
  );
}
