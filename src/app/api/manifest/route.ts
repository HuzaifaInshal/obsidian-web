import { noteDisplayTitle, noteRouteUrl, validateVaultPath } from "@/lib/paths";

export const dynamic = "force-dynamic";

/**
 * Per-note PWA manifest: `/api/manifest?path=auths.md`.
 *
 * Installing from a note page creates a standalone app whose home-screen
 * label is the note's title (e.g. "Auths") and whose start_url opens that
 * note directly.
 *
 * This endpoint is intentionally reachable without the session cookie:
 * browsers fetch web app manifests for installability checks without
 * credentials. It never reads the vault or note contents — it only echoes a
 * title derived from the (validated) path it was given, and the `start_url`
 * it points to redirects to `/login` until the user is authenticated.
 */
export async function GET(request: Request): Promise<Response> {
  const rawPath = new URL(request.url).searchParams.get("path");
  const validated = validateVaultPath(rawPath);
  if (!validated.ok) {
    return Response.json(
      { error: validated.error },
      { status: 404, headers: { "Cache-Control": "no-store" } },
    );
  }

  const path = validated.path;
  const title = noteDisplayTitle(path);
  const startUrl = noteRouteUrl(path);

  const manifest = {
    id: startUrl,
    name: title,
    short_name: title,
    description: `Note from your Obsidian Web vault: ${path}`,
    start_url: startUrl,
    // Scoping the app to its own note URL gives every note a distinct app
    // identity, so installing one note does not hijack links to other notes.
    scope: startUrl,
    display: "standalone",
    display_override: ["standalone", "minimal-ui"],
    orientation: "any",
    background_color: "#181818",
    theme_color: "#1e1e1e",
    categories: ["productivity", "notes"],
    icons: [
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };

  return new Response(JSON.stringify(manifest), {
    status: 200,
    headers: {
      "Content-Type": "application/manifest+json; charset=utf-8",
      "Cache-Control": "public, max-age=0, must-revalidate",
    },
  });
}
