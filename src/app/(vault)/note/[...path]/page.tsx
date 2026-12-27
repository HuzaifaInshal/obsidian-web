import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { NoteRouteSync } from "@/components/workspace/NoteRouteSync";
import { noteDisplayTitle, validateVaultPath } from "@/lib/paths";

interface NotePageProps {
  params: Promise<{ path: string[] }>;
}

/**
 * Dynamic route params can arrive URL-encoded on client navigations while
 * `generateMetadata` receives them already decoded, so decode each segment
 * defensively (exactly once) before validating. Without this, spaces and
 * Unicode note names would be re-encoded on every route sync.
 */
function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

async function resolveNotePath(params: NotePageProps["params"]): Promise<string | null> {
  const { path } = await params;
  if (!Array.isArray(path) || path.length === 0) return null;
  const validated = validateVaultPath(path.map(decodeSegment).join("/"));
  return validated.ok ? validated.path : null;
}

/**
 * Per-note metadata: the document title and the installable PWA manifest both
 * use the note's title (`auths.md` → "Auths"), so installing from this page
 * creates a home-screen app named after the note that opens this exact URL.
 */
export async function generateMetadata({ params }: NotePageProps): Promise<Metadata> {
  const path = await resolveNotePath(params);
  if (!path) {
    return { title: "Note" };
  }
  const title = noteDisplayTitle(path);
  return {
    title,
    applicationName: title,
    manifest: `/api/manifest?path=${encodeURIComponent(path)}`,
    appleWebApp: {
      capable: true,
      title,
      statusBarStyle: "black-translucent",
    },
  };
}

/** Shareable note URL (`/note/folder/My%20Note.md`) — opens the note directly. */
export default async function NotePage({ params }: NotePageProps) {
  const path = await resolveNotePath(params);
  if (!path) redirect("/");
  return <NoteRouteSync path={path} />;
}
