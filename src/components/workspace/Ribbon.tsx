"use client";

import {
  FilePlus,
  FileSearch,
  LockKeyhole,
  Network,
  RefreshCw,
  Search,
  Settings,
} from "lucide-react";
import { useVault } from "@/components/workspace/VaultProvider";
import { ObsidianMark } from "@/components/icons/ObsidianMark";

interface RibbonButtonProps {
  label: string;
  shortcut?: string;
  onClick: () => void;
  children: React.ReactNode;
  active?: boolean;
  accent?: boolean;
}

function RibbonButton({
  label,
  shortcut,
  onClick,
  children,
  active = false,
  accent = false,
}: RibbonButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={[
        "group relative flex h-10 w-10 items-center justify-center rounded-lg transition-colors lg:h-9 lg:w-9",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7c3aed]/70",
        accent
          ? "text-[#c4b5fd] hover:bg-[#2a2342] hover:text-[#ede9fe]"
          : active
            ? "bg-[#2c2540] text-[#c4b5fd]"
            : "text-[#9a9a9a] hover:bg-[#2a2a2a] hover:text-[#e8e8e8]",
      ].join(" ")}
      aria-label={label}
      title={shortcut ? `${label} (${shortcut})` : label}
    >
      {children}
      <span className="ow-tooltip" role="tooltip">
        {label}
        {shortcut && <kbd className="ow-tooltip-kbd">{shortcut}</kbd>}
      </span>
    </button>
  );
}

/**
 * The 44px Obsidian-style left ribbon: quick switcher, global search, note
 * creation, graph view and settings/sync.
 */
export function Ribbon() {
  const {
    openModal,
    openGlobalSearch,
    openNewNote,
    leftTab,
    leftOpen,
    treeRefreshing,
    toggleLeftSidebar,
    showHome,
  } = useVault();

  return (
    <nav
      className="relative z-40 flex h-full w-11 shrink-0 flex-col items-center border-r border-[#262626] bg-[#1e1e1e]"
      aria-label="Vault ribbon"
    >
      <button
        type="button"
        onClick={showHome}
        className="flex h-11 w-full items-center justify-center transition-colors hover:bg-[#262626] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#7c3aed]/70"
        title="Obsidian Web — home & bookmarks"
        aria-label="Go to vault home and bookmarked notes"
      >
        <ObsidianMark className="h-[22px] w-[22px]" />
      </button>

      <div className="mt-1 flex flex-1 flex-col items-center gap-1 px-1">
        <RibbonButton
          label="Quick switcher"
          shortcut="Ctrl/⌘ O"
          onClick={() => openModal({ type: "quick-switcher" })}
        >
          <FileSearch className="h-[18px] w-[18px]" />
        </RibbonButton>

        <RibbonButton
          label="Global search"
          shortcut="Ctrl/⌘ ⇧ F"
          active={leftOpen && leftTab === "search"}
          onClick={() => openGlobalSearch()}
        >
          <Search className="h-[18px] w-[18px]" />
        </RibbonButton>

        <RibbonButton label="New note" onClick={() => openNewNote(false)}>
          <FilePlus className="h-[18px] w-[18px]" />
        </RibbonButton>

        <RibbonButton
          label="New encrypted note"
          onClick={() => openNewNote(true)}
          accent
        >
          <LockKeyhole className="h-[18px] w-[18px]" />
        </RibbonButton>

        <RibbonButton label="Graph view" onClick={() => openModal({ type: "graph" })}>
          <Network className="h-[18px] w-[18px]" />
        </RibbonButton>

        <div className="my-1.5 h-px w-5 bg-[#2f2f2f]" aria-hidden="true" />

        <RibbonButton
          label={treeRefreshing ? "Settings · syncing with GitHub…" : "Settings & vault sync"}
          onClick={() => openModal({ type: "settings" })}
        >
          {treeRefreshing ? (
            <RefreshCw className="h-[18px] w-[18px] animate-spin text-[#a78bfa]" />
          ) : (
            <Settings className="h-[18px] w-[18px]" />
          )}
        </RibbonButton>

        <div className="flex-1" />

        <RibbonButton
          label={leftOpen ? "Collapse left sidebar" : "Expand left sidebar"}
          shortcut="Ctrl/⌘ \\"
          onClick={toggleLeftSidebar}
        >
          <span className="flex h-[18px] w-[18px] items-center justify-center">
            <span className="h-3.5 w-[3px] rounded-sm bg-current opacity-80" />
            <span className="ml-[3px] h-3.5 w-2.5 rounded-sm border border-current opacity-60" />
          </span>
        </RibbonButton>
      </div>
    </nav>
  );
}
