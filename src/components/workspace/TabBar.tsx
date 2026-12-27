"use client";

import { useEffect, useRef } from "react";
import { FileText, LockKeyhole, Plus, X } from "lucide-react";
import { useVault } from "@/components/workspace/VaultProvider";
import { isTabDirty } from "@/lib/tabs";
import { displayFileName } from "@/lib/paths";
import { cn } from "@/lib/utils";
import type { Tab } from "@/types/vault";

function TabButton({
  tab,
  active,
  onActivate,
  onClose,
}: {
  tab: Tab;
  active: boolean;
  onActivate: () => void;
  onClose: () => void;
}) {
  const dirty = isTabDirty(tab);
  const tabRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (active) {
      tabRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }, [active]);

  const title = `${tab.path}${dirty ? " — unsaved changes" : ""}`;

  return (
    <div
      ref={tabRef}
      role="tab"
      aria-selected={active}
      tabIndex={active ? 0 : -1}
      title={title}
      onClick={onActivate}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onActivate();
        }
      }}
      className={cn(
        "group/tab relative flex h-full min-w-[104px] max-w-[180px] shrink-0 cursor-pointer items-center gap-1.5 border-r border-[#262626] pl-3 pr-1 text-[12.5px] transition-colors select-none sm:min-w-[112px] sm:max-w-[210px]",
        "focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[#7c3aed]",
        active
          ? "bg-[#181818] text-[#ececec]"
          : "bg-[#1b1b1b] text-[#9c9c9c] hover:bg-[#202020] hover:text-[#d4d4d4]",
      )}
    >
      {active && (
        <span
          className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-[#7c3aed] via-[#8b5cf6] to-[#a78bfa]"
          aria-hidden="true"
        />
      )}
      {tab.kind === "encrypted" ? (
        <LockKeyhole
          className={cn(
            "h-3.5 w-3.5 shrink-0",
            tab.unlocked ? "text-[#a78bfa]" : "text-[#7c6f96]",
          )}
        />
      ) : (
        <FileText
          className={cn(
            "h-3.5 w-3.5 shrink-0",
            active ? "text-[#a78bfa]" : "text-[#777]",
          )}
        />
      )}
      <span className="min-w-0 flex-1 truncate">{displayFileName(tab.path)}</span>
      {tab.saving && (
        <span
          className="mr-0.5 h-2 w-2 shrink-0 animate-pulse rounded-full bg-[#a78bfa]"
          title="Committing to GitHub…"
        />
      )}
      {!tab.saving && dirty && (
        <span
          className="mr-0.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#a78bfa]"
          title="Unsaved changes"
          aria-label="Unsaved changes"
        />
      )}
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          onClose();
        }}
        className={cn(
          "flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[#8b8b8b] transition-colors hover:bg-[#2c2c2c] hover:text-[#f0f0f0] lg:h-6 lg:w-6",
          active ? "opacity-100" : "opacity-60 sm:opacity-0 sm:group-hover/tab:opacity-100 focus-visible:opacity-100",
        )}
        aria-label={`Close ${displayFileName(tab.path)}`}
        title="Close tab"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

/** Horizontally scrollable multi-tab bar above the workspace. */
export function TabBar() {
  const { tabs, activeTabId, activateTab, closeTab, openNewNote } = useVault();

  return (
    <div className="flex h-10 shrink-0 items-stretch border-b border-[#262626] bg-[#1b1b1b] lg:h-[36px]">
      <div
        className="flex min-w-0 flex-1 items-stretch overflow-x-auto overflow-y-hidden"
        role="tablist"
        aria-label="Open notes"
      >
        {tabs.map((tab) => (
          <TabButton
            key={tab.id}
            tab={tab}
            active={tab.id === activeTabId}
            onActivate={() => activateTab(tab.id)}
            onClose={() => void closeTab(tab.id)}
          />
        ))}
        {tabs.length === 0 && (
          <div className="flex items-center px-3.5 text-[11.5px] text-[#6f6f6f]">
            No open notes
          </div>
        )}
      </div>
      <div className="flex shrink-0 items-center border-l border-[#262626] px-1.5">
        <button
          type="button"
          onClick={() => openNewNote(false)}
          className="ow-icon-btn h-8 w-8 lg:h-7 lg:w-7"
          title="New note"
          aria-label="New note"
        >
          <Plus className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
