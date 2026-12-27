"use client";

import { useMemo } from "react";
import {
  ArrowUpRight,
  Bookmark,
  FilePlus,
  FileSearch,
  FileText,
  LockKeyhole,
  Network,
  Sparkles,
  X,
} from "lucide-react";
import { useVault } from "@/components/workspace/VaultProvider";
import { ObsidianMark } from "@/components/icons/ObsidianMark";
import {
  getBaseName,
  getParentDir,
  isEncryptedPath,
  noteDisplayTitle,
} from "@/lib/paths";

/** Shown in the workspace when no note is active (homepage dashboard). */
export function EmptyState() {
  const { openNewNote, openModal, meta, bookmarks, removeBookmark, openFile, files, tree } =
    useVault();

  const visibleBookmarks = useMemo(() => {
    if (!tree) return bookmarks;
    const existing = new Set(files.map((file) => file.path));
    return bookmarks.filter((path) => existing.has(path));
  }, [bookmarks, files, tree]);

  return (
    <div className="h-full min-h-0 overflow-y-auto bg-[#181818]">
      <div className="mx-auto flex min-h-full w-full max-w-[640px] flex-col justify-center px-4 py-8 sm:px-6 sm:py-10">
        <div className="text-center">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-[#322b4a] bg-gradient-to-b from-[#242033] to-[#1a1822] shadow-xl shadow-black/30">
            <ObsidianMark className="h-9 w-9" />
          </div>
          <h1 className="mt-5 text-[22px] font-semibold tracking-tight text-[#ededed]">
            Obsidian Web
          </h1>
          <p className="mx-auto mt-1.5 max-w-[420px] text-[13px] leading-relaxed text-[#9b9b9b]">
            Your Markdown vault, versioned in a private GitHub repository.
            {meta ? (
              <>
                {" "}
                Connected to{" "}
                <span className="font-mono text-[12px] text-[#c4b5fd]">
                  {meta.owner}/{meta.repo}
                </span>
                .
              </>
            ) : (
              " Pick a note or create a new one to begin."
            )}
          </p>
        </div>

        {/* Quick actions */}
        <div className="mt-6 grid gap-2 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => openNewNote(false)}
            className="group flex min-h-[56px] items-center gap-3 rounded-xl border border-[#2f2f2f] bg-[#1e1e1e] px-3.5 py-3 text-left transition-colors hover:border-[#4b3d78] hover:bg-[#242030] active:bg-[#28203a]"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#2b2540] text-[#c4b5fd]">
              <FilePlus className="h-4 w-4" />
            </span>
            <span className="min-w-0">
              <span className="block text-[12.5px] font-medium text-[#e8e8e8]">
                New note
              </span>
              <span className="block text-[11px] text-[#7f7f7f]">
                Markdown in your vault
              </span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => openNewNote(true)}
            className="group flex min-h-[56px] items-center gap-3 rounded-xl border border-[#2f2f2f] bg-[#1e1e1e] px-3.5 py-3 text-left transition-colors hover:border-[#4b3d78] hover:bg-[#242030] active:bg-[#28203a]"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#2b2540] text-[#c4b5fd]">
              <LockKeyhole className="h-4 w-4" />
            </span>
            <span className="min-w-0">
              <span className="block text-[12.5px] font-medium text-[#e8e8e8]">
                New encrypted note
              </span>
              <span className="block text-[11px] text-[#7f7f7f]">
                AES-256-GCM, password protected
              </span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => openModal({ type: "quick-switcher" })}
            className="group flex min-h-[56px] items-center gap-3 rounded-xl border border-[#2f2f2f] bg-[#1e1e1e] px-3.5 py-3 text-left transition-colors hover:border-[#4b3d78] hover:bg-[#242030] active:bg-[#28203a]"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#232323] text-[#a8a8a8]">
              <FileSearch className="h-4 w-4" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[12.5px] font-medium text-[#e8e8e8]">
                Quick switcher
              </span>
              <span className="block text-[11px] text-[#7f7f7f]">
                Fuzzy find any note
              </span>
            </span>
            <span className="hidden shrink-0 sm:inline-flex">
              <kbd className="ow-kbd">Ctrl/⌘ O</kbd>
            </span>
          </button>

          <button
            type="button"
            onClick={() => openModal({ type: "graph" })}
            className="group flex min-h-[56px] items-center gap-3 rounded-xl border border-[#2f2f2f] bg-[#1e1e1e] px-3.5 py-3 text-left transition-colors hover:border-[#4b3d78] hover:bg-[#242030] active:bg-[#28203a]"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#232323] text-[#a8a8a8]">
              <Network className="h-4 w-4" />
            </span>
            <span className="min-w-0">
              <span className="block text-[12.5px] font-medium text-[#e8e8e8]">
                Graph view
              </span>
              <span className="block text-[11px] text-[#7f7f7f]">
                Explore wikilinks between notes
              </span>
            </span>
          </button>
        </div>

        {/* Bookmarked notes (localStorage, per browser) */}
        <section className="mt-6 text-left" aria-labelledby="bookmarks-heading">
          <div className="flex items-center justify-between gap-2 px-0.5">
            <h2
              id="bookmarks-heading"
              className="flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wider text-[#9a93ad]"
            >
              <Bookmark className="h-3.5 w-3.5 fill-[#8b5cf6] text-[#a78bfa]" />
              Bookmarked notes
              {visibleBookmarks.length > 0 && (
                <span className="rounded-full border border-[#3a3158] bg-[#28223a] px-1.5 text-[10px] font-medium leading-4 text-[#c4b5fd]">
                  {visibleBookmarks.length}
                </span>
              )}
            </h2>
            <span className="hidden text-[10.5px] text-[#6f6f6f] sm:inline">
              Saved in this browser
            </span>
          </div>

          {visibleBookmarks.length === 0 ? (
            <div className="mt-2 rounded-xl border border-dashed border-[#2f2f2f] bg-[#1a1a1a]/70 px-4 py-4 text-center text-[11.5px] leading-relaxed text-[#7a7a7a]">
              Open a note and tap the bookmark icon to pin it here for quick
              access.
            </div>
          ) : (
            <ul className="mt-2 grid gap-2 sm:grid-cols-2">
              {visibleBookmarks.map((path) => {
                const encrypted = isEncryptedPath(path);
                const folder = getParentDir(path);
                return (
                  <li
                    key={path}
                    className="group flex min-w-0 items-stretch overflow-hidden rounded-xl border border-[#2f2f2f] bg-[#1e1e1e] transition-colors hover:border-[#4b3d78] hover:bg-[#23202e]"
                  >
                    <button
                      type="button"
                      onClick={() => void openFile(path)}
                      className="flex min-w-0 flex-1 items-center gap-2.5 px-3 py-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#7c3aed]"
                      title={`Open ${path}`}
                    >
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#2b2540] text-[#c4b5fd]">
                        {encrypted ? (
                          <LockKeyhole className="h-4 w-4" />
                        ) : (
                          <FileText className="h-4 w-4" />
                        )}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[12.5px] font-medium text-[#e8e8e8]">
                          {noteDisplayTitle(path)}
                        </span>
                        <span className="block truncate font-mono text-[10px] text-[#787878]">
                          {folder ? `${folder}/` : ""}
                          {getBaseName(path)}
                        </span>
                      </span>
                      <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-[#666] transition-colors group-hover:text-[#c4b5fd]" />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeBookmark(path)}
                      className="flex w-9 shrink-0 items-center justify-center border-l border-[#2a2a2a] text-[#777] transition-colors hover:bg-[#3a1f1f] hover:text-[#fca5a5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#7c3aed]"
                      aria-label={`Remove bookmark ${noteDisplayTitle(path)}`}
                      title="Remove bookmark"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <div className="mt-7 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-[11px] text-[#6f6f6f]">
          <span className="flex items-center gap-1.5">
            <Sparkles className="h-3 w-3 text-[#8b5cf6]" />
            Wikilinks, callouts, KaTeX &amp; Mermaid
          </span>
          <span className="hidden h-3 w-px bg-[#333] sm:block" />
          <span>Every save commits to GitHub</span>
        </div>
      </div>
    </div>
  );
}
