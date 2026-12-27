import type { MetadataRoute } from "next";

/**
 * Installable PWA manifest for the whole workspace. Individual notes expose
 * their own manifest (with the note's title and URL as the app identity) via
 * `/api/manifest?path=...`.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Obsidian Web",
    short_name: "Obsidian",
    description:
      "Your Markdown vault, synced with a private GitHub repository, with zero-knowledge encrypted notes.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    display_override: ["standalone", "minimal-ui"],
    orientation: "any",
    background_color: "#181818",
    theme_color: "#1e1e1e",
    categories: ["productivity", "utilities"],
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
}
