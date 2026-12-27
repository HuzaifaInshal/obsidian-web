"use client";

import { useEffect, useRef } from "react";
import { useVault } from "@/components/workspace/VaultProvider";

/**
 * Connects the URL (`/` or `/note/[...path]`) to the workspace's active tab.
 *
 * - Opening a note URL directly (`/note/auths.md`) loads and focuses that note.
 * - Navigating between note URLs (browser back/forward, edited address) opens
 *   or activates the matching tab; `/` returns to the bookmarks dashboard.
 * - In-app note switches update the URL from `VaultProvider`, and this effect
 *   notices the matching tab is already open, so it never reloads the file.
 * - An unsaved new note also lives at `/` (it has no GitHub path yet), so `/`
 *   leaves a new-note tab focused instead of jumping to the dashboard. The
 *   ribbon's home button clears the active tab first, so it still reaches the
 *   dashboard.
 */
export function NoteRouteSync({ path }: { path: string | null }) {
  const { tabs, activeTab, openFile, activateTab, showHome } = useVault();
  const handledPathRef = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    if (handledPathRef.current === path) return;
    handledPathRef.current = path;

    if (path === null) {
      if (activeTab?.isNew) return;
      showHome();
      return;
    }

    const existing = tabs.find((tab) => tab.path === path);
    if (existing) {
      activateTab(existing.id);
      return;
    }
    void openFile(path);
  }, [path, tabs, activeTab, openFile, activateTab, showHome]);

  return null;
}
