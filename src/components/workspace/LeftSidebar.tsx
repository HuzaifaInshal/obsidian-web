"use client";

import {
  FilePlus,
  FileSearch,
  FolderPlus,
  FolderTree,
  Loader2,
  RefreshCw,
  X,
} from "lucide-react";
import { useVault } from "@/components/workspace/VaultProvider";
import { FileExplorer } from "./FileExplorer";
import { SearchPanel } from "./SearchPanel";
import { cn } from "@/lib/utils";
import type { LeftTab } from "@/types/vault";

interface LeftSidebarProps {
  onClose?: () => void;
  className?: string;
}

const LEFT_TABS: Array<{ id: LeftTab; label: string; icon: React.ReactNode }> = [
  { id: "files", label: "Files", icon: <FolderTree className="h-3.5 w-3.5" /> },
  { id: "search", label: "Search", icon: <FileSearch className="h-3.5 w-3.5" /> },
];

/** Left sidebar: file explorer or global search, with vault action buttons. */
export function LeftSidebar({ onClose, className }: LeftSidebarProps) {
  const {
    leftTab,
    setLeftTab,
    openNewNote,
    openModal,
    syncVault,
    treeRefreshing,
    activeTab,
  } = useVault();

  const initialNewFolder =
    activeTab && activeTab.path.includes("/")
      ? activeTab.path.slice(0, activeTab.path.lastIndexOf("/"))
      : "";

  return (
    <aside
      className={cn(
        "flex h-full min-h-0 flex-col border-r border-[#262626] bg-[#1e1e1e]",
        className,
      )}
      aria-label="Vault navigation"
    >
      <div className="flex h-11 shrink-0 items-center gap-1 border-b border-[#262626] px-2 lg:h-[38px]">
        <div className="flex min-w-0 flex-1 items-center gap-0.5" role="tablist" aria-label="Left sidebar">
          {LEFT_TABS.map((tab) => {
            const active = leftTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setLeftTab(tab.id)}
                className={cn(
                  "flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[12px] font-medium transition-colors lg:h-7 lg:px-2 lg:text-[11.5px]",
                  active
                    ? "bg-[#2c2540] text-[#d7ccff]"
                    : "text-[#8f8f8f] hover:bg-[#282828] hover:text-[#d6d6d6]",
                )}
                title={tab.label}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          {leftTab === "files" && (
            <>
              <button
                type="button"
                onClick={() => openNewNote(false)}
                className="ow-icon-btn h-8 w-8 lg:h-6 lg:w-6"
                title="New note"
                aria-label="New note"
              >
                <FilePlus className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => openModal({ type: "new-folder", initialFolder: initialNewFolder })}
                className="ow-icon-btn h-8 w-8 lg:h-6 lg:w-6"
                title="New folder"
                aria-label="New folder"
              >
                <FolderPlus className="h-3.5 w-3.5" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => void syncVault()}
            disabled={treeRefreshing}
            className="ow-icon-btn h-8 w-8 lg:h-6 lg:w-6"
            title="Refresh vault from GitHub"
            aria-label="Refresh vault from GitHub"
          >
            {treeRefreshing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="ow-icon-btn h-8 w-8 lg:h-6 lg:w-6"
              title="Close sidebar"
              aria-label="Close sidebar"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1">
        {leftTab === "files" ? <FileExplorer /> : <SearchPanel />}
      </div>
    </aside>
  );
}
