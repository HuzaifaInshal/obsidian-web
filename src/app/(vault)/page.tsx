import type { Metadata } from "next";
import { NoteRouteSync } from "@/components/workspace/NoteRouteSync";

export const metadata: Metadata = {
  title: {
    absolute: "Obsidian Web",
  },
  applicationName: "Obsidian Web",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "Obsidian Web",
    statusBarStyle: "black-translucent",
  },
};

/** Vault homepage: shows the workspace with the bookmarked-notes dashboard. */
export default function VaultHomePage() {
  return <NoteRouteSync path={null} />;
}
