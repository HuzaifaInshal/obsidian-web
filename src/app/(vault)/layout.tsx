import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { WorkspaceShell } from "@/components/workspace/WorkspaceShell";
import { isAllowedGithubLogin } from "@/lib/auth-utils";

export const dynamic = "force-dynamic";

/**
 * Authenticated vault layout shared by the homepage (`/`) and shareable note
 * routes (`/note/[...path]`). Keeping the workspace provider in this layout
 * means switching notes / following note URLs preserves open tabs and editor
 * state while the URL and page metadata (including the per-note PWA manifest)
 * still change per note.
 */
export default async function VaultLayout({ children }: { children: ReactNode }) {
  const session = await auth();
  const login = session?.user?.githubLogin ?? null;

  if (!session?.user || !isAllowedGithubLogin(login) || !login) {
    redirect("/login");
  }

  return (
    <WorkspaceShell
      user={{
        login,
        name: session.user.name ?? null,
        image: session.user.image ?? null,
      }}
    >
      {children}
    </WorkspaceShell>
  );
}
