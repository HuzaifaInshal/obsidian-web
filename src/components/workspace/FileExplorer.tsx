"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  File,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  Loader2,
  LockKeyhole,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import { useVault } from "@/components/workspace/VaultProvider";
import { displayFileName, getParentDir, isEncryptedPath } from "@/lib/paths";
import { cn } from "@/lib/utils";
import type { FileNode, FolderNode, TreeNode } from "@/types/vault";

/** Keep only folders/files whose path matches the filter (ancestors stay visible). */
function filterTree(folder: FolderNode, needle: string): FolderNode | null {
  if (!needle) return folder;
  const children: TreeNode[] = [];
  for (const child of folder.children) {
    if (child.type === "folder") {
      const filtered = filterTree(child, needle);
      if (filtered) children.push(filtered);
    } else if (
      child.path.toLowerCase().includes(needle) ||
      displayFileName(child.path).toLowerCase().includes(needle)
    ) {
      children.push(child);
    }
  }
  if (children.length === 0) return null;
  return { ...folder, children };
}

function fileIcon(file: FileNode, active: boolean) {
  if (isEncryptedPath(file.path)) {
    return (
      <LockKeyhole
        className={cn(
          "h-3.5 w-3.5 shrink-0",
          active ? "text-[#c4b5fd]" : "text-[#8a7bb8]",
        )}
      />
    );
  }
  if (/\.(md|markdown)$/i.test(file.path)) {
    return (
      <FileText
        className={cn("h-3.5 w-3.5 shrink-0", active ? "text-[#c4b5fd]" : "text-[#7e7e7e]")}
      />
    );
  }
  return (
    <File
      className={cn("h-3.5 w-3.5 shrink-0", active ? "text-[#c4b5fd]" : "text-[#707070]")}
    />
  );
}

interface TreeRowsProps {
  folder: FolderNode;
  depth: number;
  activePath: string | null;
  collapsed: Set<string>;
  onToggleFolder: (path: string) => void;
  onOpenFile: (path: string) => void;
}

function TreeRows({
  folder,
  depth,
  activePath,
  collapsed,
  onToggleFolder,
  onOpenFile,
}: TreeRowsProps) {
  return (
    <>
      {folder.children.map((node) => {
        if (node.type === "folder") {
          const isCollapsed = collapsed.has(node.path);
          const indent = 8 + depth * 14;
          return (
            <div key={`folder-${node.path}`}>
              <button
                type="button"
                onClick={() => onToggleFolder(node.path)}
                className="group flex h-9 w-full items-center gap-1.5 rounded-md pr-2 text-left text-[13px] text-[#bdbdbd] transition-colors hover:bg-[#262626] hover:text-[#f0f0f0] lg:h-[28px] lg:text-[12.5px]"
                style={{ paddingLeft: `${indent}px` }}
                title={node.path}
                aria-expanded={!isCollapsed}
              >
                {isCollapsed ? (
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#707070]" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#8a8a8a]" />
                )}
                {isCollapsed ? (
                  <Folder className="h-3.5 w-3.5 shrink-0 text-[#8c7fc0]" />
                ) : (
                  <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[#a394e0]" />
                )}
                <span className="min-w-0 flex-1 truncate">{node.name}</span>
                <span className="shrink-0 text-[10px] tabular-nums text-[#5f5f5f] group-hover:text-[#8a8a8a]">
                  {node.children.length}
                </span>
              </button>
              {!isCollapsed && node.children.length > 0 && (
                <TreeRows
                  folder={node}
                  depth={depth + 1}
                  activePath={activePath}
                  collapsed={collapsed}
                  onToggleFolder={onToggleFolder}
                  onOpenFile={onOpenFile}
                />
              )}
            </div>
          );
        }

        const active = node.path === activePath;
        const indent = 8 + depth * 14;
        return (
          <button
            key={`file-${node.path}`}
            type="button"
            onClick={() => onOpenFile(node.path)}
            className={cn(
              "group relative flex h-9 w-full items-center gap-1.5 rounded-md pr-2 text-left text-[13px] transition-colors lg:h-[28px] lg:text-[12.5px]",
              active
                ? "bg-[#2b2440] font-medium text-[#e4dcff]"
                : "text-[#b7b7b7] hover:bg-[#252525] hover:text-[#eeeeee]",
            )}
            style={{ paddingLeft: `${indent + 19}px` }}
            title={node.path}
          >
            {active && (
              <span
                className="absolute left-0 top-1/2 h-4 w-[2px] -translate-y-1/2 rounded-r bg-[#8b5cf6]"
                aria-hidden="true"
              />
            )}
            {fileIcon(node, active)}
            <span className="min-w-0 flex-1 truncate">{displayFileName(node.path)}</span>
          </button>
        );
      })}
    </>
  );
}

/** Collapsible vault file tree with an inline filename filter. */
export function FileExplorer() {
  const {
    activeTab,
    fileTree,
    files,
    treeLoading,
    treeRefreshing,
    treeError,
    refreshTree,
    syncVault,
    openFile,
    openModal,
    openNewNote,
  } = useVault();

  const [filter, setFilter] = useState("");
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());

  const normalizedFilter = filter.trim().toLowerCase();
  const visibleTree = useMemo(
    () => filterTree(fileTree, normalizedFilter),
    [fileTree, normalizedFilter],
  );

  const toggleFolder = (path: string) => {
    setCollapsed((previous) => {
      const next = new Set(previous);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const handleOpenFile = (path: string) => {
    void openFile(path);
  };

  const active = activeTab?.path ?? null;
  const initialNewFolder = activeTab ? getParentDir(activeTab.path) : "";

  const showInitialLoading = treeLoading && !treeError && files.length === 0 && fileTree.children.length === 0;
  const showLoadError = Boolean(treeError) && files.length === 0 && fileTree.children.length === 0;

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Inline file filter */}
      <div className="shrink-0 px-2 pb-1 pt-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6f6f6f]" />
          <input
            type="text"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            placeholder="Filter files…"
            aria-label="Filter files in the vault"
            className="h-9 w-full rounded-md border border-[#2d2d2d] bg-[#171717] pl-8 pr-8 text-[12px] text-[#dadada] outline-none transition-colors placeholder:text-[#666] focus:border-[#6d4bc7] focus:ring-1 focus:ring-[#7c3aed]/30 lg:h-8 lg:pr-7"
            spellCheck={false}
            autoComplete="off"
          />
          {filter && (
            <button
              type="button"
              onClick={() => setFilter("")}
              className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded text-[#7a7a7a] hover:bg-[#2c2c2c] hover:text-[#dedede] lg:h-5 lg:w-5"
              aria-label="Clear file filter"
              title="Clear filter"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>

      {treeError && (files.length > 0 || fileTree.children.length > 0) && (
        <div className="mx-2 mb-1.5 flex items-start gap-2 rounded-md border border-[#5a2a2a] bg-[#2a1818] px-2.5 py-2 text-[11px] leading-relaxed text-[#fbd5d5]">
          <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-[#f87171]" />
          <span className="min-w-0 flex-1 break-words">
            {treeError} Showing the last loaded tree.
          </span>
          <button
            type="button"
            onClick={() => void refreshTree(true)}
            className="shrink-0 font-medium text-[#fca5a5] underline-offset-2 hover:underline"
          >
            Retry
          </button>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-3">
        {showInitialLoading && (
          <div className="flex flex-col items-center justify-center gap-2 py-10 text-[12px] text-[#888]">
            <Loader2 className="h-4 w-4 animate-spin text-[#a78bfa]" />
            Loading vault from GitHub…
          </div>
        )}

        {showLoadError && (
          <div className="px-2 py-6 text-center">
            <AlertTriangle className="mx-auto h-5 w-5 text-[#f87171]" />
            <p className="mt-2 text-[12.5px] font-medium text-[#e5e5e5]">
              Could not load the vault
            </p>
            <p className="mt-1 break-words text-[11.5px] leading-relaxed text-[#9a9a9a]">
              {treeError}
            </p>
            <button
              type="button"
              onClick={() => void syncVault()}
              disabled={treeRefreshing}
              className="ow-btn ow-btn-secondary mt-3"
            >
              {treeRefreshing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              Try again
            </button>
          </div>
        )}

        {!showInitialLoading && !showLoadError && fileTree.children.length === 0 && !normalizedFilter && (
          <div className="px-2 py-8 text-center">
            <FolderPlus className="mx-auto h-6 w-6 text-[#5e5e5e]" />
            <p className="mt-2.5 text-[12.5px] text-[#b5b5b5]">This vault is empty</p>
            <p className="mt-1 text-[11.5px] leading-relaxed text-[#777]">
              Create your first note, or add one straight from the ribbon.
            </p>
            <div className="mt-3 flex justify-center gap-2">
              <button
                type="button"
                onClick={() => openNewNote(false)}
                className="ow-btn ow-btn-primary ow-btn-sm"
              >
                New note
              </button>
              <button
                type="button"
                onClick={() => openModal({ type: "new-folder", initialFolder: "" })}
                className="ow-btn ow-btn-secondary ow-btn-sm"
              >
                New folder
              </button>
            </div>
          </div>
        )}

        {!showInitialLoading && !showLoadError && normalizedFilter && !visibleTree && (
          <div className="px-3 py-8 text-center text-[12px] leading-relaxed text-[#888]">
            No files match{" "}
            <span className="font-medium text-[#d0c6f5]">&ldquo;{filter.trim()}&rdquo;</span>.
          </div>
        )}

        {!showInitialLoading && visibleTree && visibleTree.children.length > 0 && (
          <TreeRows
            folder={visibleTree}
            depth={0}
            activePath={active}
            collapsed={collapsed}
            onToggleFolder={toggleFolder}
            onOpenFile={handleOpenFile}
          />
        )}
      </div>

      <div className="flex shrink-0 items-center justify-between border-t border-[#262626] px-3 py-1.5 text-[10.5px] text-[#6f6f6f]">
        <span>
          {files.length} file{files.length === 1 ? "" : "s"}
        </span>
        <button
          type="button"
          onClick={() => openModal({ type: "new-folder", initialFolder: initialNewFolder })}
          className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] text-[#8f8f8f] transition-colors hover:bg-[#2a2a2a] hover:text-[#e0e0e0]"
          title="Create a folder"
        >
          <FolderPlus className="h-3 w-3" />
          New folder
        </button>
      </div>
    </div>
  );
}
