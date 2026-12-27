"use client";

import { useMemo } from "react";
import { Loader2, LogOut } from "lucide-react";
import { signOutFromVault } from "@/app/actions";
import { useVault } from "@/components/workspace/VaultProvider";
import { countCharacters, countWords } from "@/lib/markdown";
import { isTabDirty, isTabReadable } from "@/lib/tabs";
import { cn, formatCount } from "@/lib/utils";

interface SyncStatus {
  label: string;
  dotClass: string;
  textClass: string;
  pulse?: boolean;
}

function syncStatusFor(
  tab: ReturnType<typeof useVault>["activeTab"],
): SyncStatus {
  if (!tab) {
    return {
      label: "Synced",
      dotClass: "bg-[#4ade80]",
      textClass: "text-[#9a9a9a]",
    };
  }
  if (tab.saving) {
    return {
      label: "Committing...",
      dotClass: "bg-[#a78bfa]",
      textClass: "text-[#c4b5fd]",
      pulse: true,
    };
  }
  if (tab.loading) {
    return {
      label: "Loading…",
      dotClass: "bg-[#a78bfa]",
      textClass: "text-[#a0a0a0]",
      pulse: true,
    };
  }
  if (tab.error) {
    return {
      label: "Load failed",
      dotClass: "bg-[#f87171]",
      textClass: "text-[#fca5a5]",
    };
  }
  if (tab.binary) {
    return {
      label: "Saved",
      dotClass: "bg-[#4ade80]",
      textClass: "text-[#9a9a9a]",
    };
  }
  if (isTabDirty(tab)) {
    return {
      label: "Unsaved changes",
      dotClass: "bg-[#fbbf24]",
      textClass: "text-[#fcd34d]",
    };
  }
  return {
    label: "Saved",
    dotClass: "bg-[#4ade80]",
    textClass: "text-[#9a9a9a]",
  };
}

/** 24px status bar: backlinks, word/char counts, sync state and sign out. */
export function StatusBar() {
  const { activeTab, backlinks, meta } = useVault();

  const readable = Boolean(activeTab && isTabReadable(activeTab));
  const stats = useMemo(() => {
    const text = readable && activeTab ? activeTab.content : "";
    return {
      words: countWords(text),
      characters: countCharacters(text),
    };
  }, [activeTab, readable]);

  const status = syncStatusFor(activeTab);

  const backlinkCount = backlinks.items.length;
  const backlinksLoading = backlinks.loading;
  const backlinkError = Boolean(backlinks.error);

  return (
    <footer
      className="flex h-8 shrink-0 items-center justify-between gap-2 border-t border-[#262626] bg-[#181818] px-2.5 text-[11px] leading-none text-[#8a8a8a] select-none lg:h-[24px] lg:text-[10.5px]"
      aria-label="Status bar"
    >
      <div className="flex min-w-0 items-center gap-2 overflow-hidden">
        <span
          className="flex shrink-0 items-center gap-1.5"
          title={
            backlinkError
              ? "Could not load backlinks"
              : backlinksLoading
                ? "Loading backlinks…"
                : "Notes that link to the active note"
          }
        >
          {backlinksLoading ? (
            <Loader2 className="h-3 w-3 animate-spin text-[#a78bfa]" />
          ) : (
            <span
              className={cn(
                "h-1.5 w-1.5 rounded-full",
                backlinkError ? "bg-[#f87171]" : "bg-[#8b5cf6]",
              )}
            />
          )}
          <span className="tabular-nums">
            {backlinkCount} backlink{backlinkCount === 1 ? "" : "s"}
          </span>
        </span>

        {meta && (
          <>
            <span className="h-3 w-px shrink-0 bg-[#333]" aria-hidden="true" />
            <span
              className="hidden min-w-0 truncate font-mono text-[10px] text-[#6f6f6f] md:inline"
              title={`${meta.owner}/${meta.repo} · ${meta.branch}`}
            >
              {meta.owner}/{meta.repo}@{meta.branch}
            </span>
          </>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <span
          className="hidden tabular-nums sm:inline"
          title="Word count (active note)"
        >
          {formatCount(stats.words)} word{stats.words === 1 ? "" : "s"}
        </span>
        <span className="hidden h-3 w-px bg-[#333] sm:block" aria-hidden="true" />
        <span
          className="hidden tabular-nums sm:inline"
          title="Character count (active note)"
        >
          {formatCount(stats.characters)} character{stats.characters === 1 ? "" : "s"}
        </span>
        <span className="hidden h-3 w-px bg-[#333] sm:block" aria-hidden="true" />

        <span
          className={cn(
            "flex items-center gap-1.5 whitespace-nowrap font-medium",
            status.textClass,
          )}
          title="Sync status with GitHub"
          aria-live="polite"
        >
          <span
            className={cn("h-1.5 w-1.5 rounded-full", status.dotClass, status.pulse && "animate-pulse")}
          />
          {status.label}
        </span>

        <span className="h-3 w-px bg-[#333]" aria-hidden="true" />

        <form action={signOutFromVault}>
          <button
            type="submit"
            className="flex h-7 items-center gap-1 rounded px-1.5 text-[11px] text-[#9a9a9a] transition-colors hover:bg-[#2a2a2a] hover:text-[#f0f0f0] lg:h-auto lg:px-1 lg:py-0.5 lg:text-[10.5px]"
            title="Sign out of the vault"
            aria-label="Sign out"
          >
            <LogOut className="h-3 w-3" />
            <span>Logout</span>
          </button>
        </form>
      </div>
    </footer>
  );
}
