"use client";

import { useEffect, useRef, useState } from "react";
import {
  BookOpen,
  Bookmark,
  BookmarkCheck,
  ChevronRight,
  Columns2,
  Copy,
  FileText,
  Link2,
  Loader2,
  Lock,
  LockKeyhole,
  MoreHorizontal,
  PanelRight,
  Pencil,
  Save,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { useVault } from "@/components/workspace/VaultProvider";
import { copyToClipboard } from "@/lib/clipboard";
import { isExcelLiteFile } from "@/lib/excellite";
import { displayFileName, noteRouteUrl, noteTitle } from "@/lib/paths";
import { isTabDirty, isTabReadable } from "@/lib/tabs";
import { cn } from "@/lib/utils";
import type { ViewMode } from "@/types/vault";

const VIEW_MODES: Array<{
  mode: ViewMode;
  label: string;
  title: string;
  icon: React.ReactNode;
}> = [
  { mode: "edit", label: "Edit", title: "Edit view", icon: <Pencil className="h-3.5 w-3.5" /> },
  {
    mode: "split",
    label: "Split",
    title: "Split view (editor + preview)",
    icon: <Columns2 className="h-3.5 w-3.5" />,
  },
  {
    mode: "reading",
    label: "Reading",
    title: "Reading view (Ctrl/⌘+E)",
    icon: <BookOpen className="h-3.5 w-3.5" />,
  },
];

/** Note header: breadcrumbs, view switcher, lock/selection crypto, save and More menu. */
export function NoteHeader() {
  const {
    activeTab: tab,
    viewMode,
    setViewMode,
    saveTab,
    lockTab,
    deleteTab,
    openModal,
    toggleRightSidebar,
    addToast,
    bookmarks,
    toggleBookmark,
  } = useVault();

  // The menu is bound to the tab it was opened on, so switching tabs closes it
  // automatically without a reset effect.
  const [menuTabId, setMenuTabId] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const menuOpen = Boolean(tab && menuTabId === tab.id);
  const setMenuOpen = (open: boolean) => setMenuTabId(open ? (tab?.id ?? null) : null);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuTabId(null);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuTabId(null);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  if (!tab) return null;

  const readable = isTabReadable(tab);
  const dirty = isTabDirty(tab);
  const saving = tab.saving;
  const isSpreadsheet = tab.kind === "text" && isExcelLiteFile(tab.path, tab.content);
  const isEncrypted = tab.kind === "encrypted";
  const unlocked = tab.unlocked;
  const variant = tab.selectionVariant;
  const bookmarked = bookmarks.includes(tab.path);

  const segments = tab.path.split("/").filter(Boolean);
  const folderSegments = segments.slice(0, -1);
  const fileName = displayFileName(tab.path);

  const selectionCryptoDisabled =
    saving || !readable || variant === "none" || (isEncrypted && !unlocked);

  const handleLockButton = () => {
    if (isEncrypted) {
      if (unlocked) void lockTab(tab.id);
      return;
    }
    if (variant === "none" || saving || !readable) return;
    openModal({ type: "selection-crypto", tabId: tab.id, action: variant });
  };

  const handleCopyWikilink = async () => {
    const link = `[[${noteTitle(tab.path)}]]`;
    const ok = await copyToClipboard(link);
    setMenuOpen(false);
    if (ok) addToast(`Copied ${link} to the clipboard.`, "success");
    else addToast("Could not access the clipboard in this browser.", "error");
  };

  const handleCopyNoteLink = async () => {
    const link = `${window.location.origin}${noteRouteUrl(tab.path)}`;
    const ok = await copyToClipboard(link);
    setMenuOpen(false);
    if (ok) addToast("Copied shareable note link to the clipboard.", "success");
    else addToast("Could not access the clipboard in this browser.", "error");
  };

  const renameDisabled =
    tab.isNew ||
    tab.loading ||
    Boolean(tab.error) ||
    saving ||
    dirty ||
    !tab.sha;

  const deleteDisabled = saving || (!tab.isNew && !tab.sha);

  const lockTitle = isEncrypted
    ? unlocked
      ? saving
        ? "Wait for the save to finish before locking"
        : "Lock note — wipe the decrypted text and password from memory"
      : "This note is locked. Unlock it to view or edit the text."
    : variant === "decrypt"
      ? "Decrypt the mdenc block containing the cursor"
      : variant === "encrypt"
        ? "Encrypt the selected text into an mdenc block"
        : "Select text to encrypt, or place the cursor inside an mdenc block to decrypt";

  return (
    <header className="flex h-11 shrink-0 items-center gap-1.5 border-b border-[#262626] bg-[#1a1a1a] pl-2 pr-1.5 sm:gap-2 sm:pl-3 sm:pr-2 lg:h-[42px]">
      {/* Breadcrumbs */}
      <div className="flex min-w-0 flex-1 items-center gap-1 text-[12px] text-[#8f8f8f]">
        <FileText className="hidden h-3.5 w-3.5 shrink-0 text-[#777] sm:block" />
        <nav
          className="hidden min-w-0 items-center gap-1 overflow-hidden sm:flex"
          aria-label="Note path"
          title={tab.path}
        >
          {folderSegments.map((segment, index) => (
            <span key={`${segment}-${index}`} className="flex min-w-0 items-center gap-1">
              <span className="max-w-[130px] truncate">{segment}</span>
              <ChevronRight className="h-3 w-3 shrink-0 text-[#555]" />
            </span>
          ))}
          <span className="flex items-center gap-1 truncate font-medium text-[#d2d2d2]">
            {isEncrypted &&
              (unlocked ? (
                <LockKeyhole className="h-3 w-3 shrink-0 text-[#a78bfa]" />
              ) : (
                <Lock className="h-3 w-3 shrink-0 text-[#7c6f96]" />
              ))}
            <span className="truncate">{fileName}</span>
          </span>
        </nav>
        <span className="flex min-w-0 items-center gap-1.5 sm:hidden">
          {isEncrypted &&
            (unlocked ? (
              <LockKeyhole className="h-3 w-3 shrink-0 text-[#a78bfa]" />
            ) : (
              <Lock className="h-3 w-3 shrink-0 text-[#7c6f96]" />
            ))}
          <span className="truncate font-medium text-[#d2d2d2]">{fileName}</span>
        </span>
      </div>

      {/* Actions */}
      <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
        {!isSpreadsheet && (
          <>
            {/* View mode */}
            <div
              className="flex items-center rounded-md border border-[#2d2d2d] bg-[#151515] p-0.5"
              role="group"
              aria-label="Editor view mode"
            >
              {VIEW_MODES.map((option) => {
                const active = viewMode === option.mode;
                return (
                  <button
                    key={option.mode}
                    type="button"
                    disabled={!readable}
                    onClick={() => setViewMode(option.mode)}
                    className={cn(
                      "flex h-7 items-center gap-1 rounded px-2 text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-35 lg:h-6 lg:px-1.5",
                      active
                        ? "bg-[#2e2740] text-[#d7ccff] shadow-sm shadow-black/30"
                        : "text-[#8c8c8c] hover:bg-[#262626] hover:text-[#d6d6d6]",
                    )}
                    title={
                      readable
                        ? option.title
                        : "Unlock this note to change the view"
                    }
                    aria-label={option.label}
                    aria-pressed={active}
                  >
                    {option.icon}
                    <span className="hidden md:inline">{option.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Lock note / selection encrypt-decrypt */}
            <button
              type="button"
              onClick={handleLockButton}
              disabled={
                saving || (!isEncrypted && selectionCryptoDisabled) || (isEncrypted && !unlocked)
              }
              className={cn(
                "flex h-8 items-center gap-1.5 rounded-md border px-2 text-[11.5px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 lg:h-7",
                isEncrypted && unlocked
                  ? "border-[#41356b] bg-[#261f3a] text-[#d4c7ff] hover:border-[#5b4a99] hover:bg-[#30264a]"
                  : !isEncrypted && variant !== "none"
                    ? "border-[#41356b] bg-[#261f3a] text-[#d4c7ff] hover:border-[#5b4a99] hover:bg-[#30264a]"
                    : "border-[#2e2e2e] bg-[#202020] text-[#8a8a8a]",
              )}
              title={lockTitle}
              aria-label={
                isEncrypted
                  ? unlocked
                    ? "Lock note"
                    : "Note locked"
                  : variant === "decrypt"
                    ? "Decrypt selected mdenc block"
                    : "Encrypt selected text"
              }
            >
              {saving && isEncrypted ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : isEncrypted ? (
                unlocked ? (
                  <Lock className="h-3.5 w-3.5" />
                ) : (
                  <LockKeyhole className="h-3.5 w-3.5" />
                )
              ) : variant === "decrypt" ? (
                <ShieldCheck className="h-3.5 w-3.5" />
              ) : (
                <Lock className="h-3.5 w-3.5" />
              )}
              <span className="hidden min-[370px]:inline">
                {isEncrypted
                  ? unlocked
                    ? "Lock note"
                    : "Locked"
                  : variant === "decrypt"
                    ? "Decrypt"
                    : "Encrypt"}
              </span>
            </button>
          </>
        )}

        {/* Save */}
        <button
          type="button"
          onClick={() => void saveTab(tab.id)}
          disabled={!readable || saving || !dirty}
          className={cn(
            "flex h-8 items-center gap-1.5 rounded-md border px-2 text-[11.5px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 lg:h-7",
            dirty && readable
              ? "border-[#7c3aed] bg-[#6d33d6] text-white shadow-sm shadow-black/30 hover:bg-[#7c3aed]"
              : "border-[#2e2e2e] bg-[#202020] text-[#9a9a9a]",
          )}
          title={
            saving
              ? "Committing to GitHub…"
              : dirty
                ? "Save and commit to GitHub (Ctrl/⌘+S)"
                : "No unsaved changes"
          }
          aria-label="Save note"
        >
          {saving ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Save className="h-3.5 w-3.5" />
          )}
          <span className="hidden sm:inline">{saving ? "Saving…" : "Save"}</span>
        </button>

        {/* Bookmark (desktop; mobile uses the More menu) */}
        <button
          type="button"
          onClick={() => toggleBookmark(tab.path)}
          className={cn(
            "hidden h-8 w-8 items-center justify-center rounded-md border transition-colors sm:flex lg:h-7 lg:w-7",
            bookmarked
              ? "border-[#6d4b2a] bg-[#2c2114] text-[#fbbf24] hover:border-[#916437] hover:bg-[#3a2a18]"
              : "border-[#2e2e2e] bg-[#202020] text-[#a8a8a8] hover:bg-[#2b2b2b] hover:text-[#f0f0f0]",
          )}
          aria-pressed={bookmarked}
          aria-label={bookmarked ? "Remove bookmark" : "Bookmark note"}
          title={
            bookmarked
              ? "Remove bookmark from homepage"
              : "Bookmark this note on the homepage (saved in this browser)"
          }
        >
          {bookmarked ? (
            <BookmarkCheck className="h-4 w-4" />
          ) : (
            <Bookmark className="h-4 w-4" />
          )}
        </button>

        {/* Right sidebar: backlinks, outline, tags */}
        <button
          type="button"
          onClick={toggleRightSidebar}
          className="flex h-8 w-8 items-center justify-center rounded-md border border-[#2e2e2e] bg-[#202020] text-[#a8a8a8] transition-colors hover:bg-[#2b2b2b] hover:text-[#f0f0f0] lg:h-7 lg:w-7"
          aria-label="Toggle right sidebar (backlinks, outline, tags)"
          title="Toggle right sidebar — Backlinks, Outline, Tags"
        >
          <PanelRight className="h-4 w-4" />
        </button>

        {/* More menu */}
        <div className="relative" ref={menuRef}>
          <button
            type="button"
            onClick={() => setMenuTabId((current) => (current === tab.id ? null : tab.id))}
            className={cn(
              "flex h-8 w-8 items-center justify-center rounded-md border border-[#2e2e2e] bg-[#202020] text-[#a8a8a8] transition-colors hover:bg-[#2b2b2b] hover:text-[#f0f0f0] lg:h-7 lg:w-7",
              menuOpen && "bg-[#2b2b2b] text-[#f0f0f0]",
            )}
            aria-label="More note actions"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            title="More actions"
          >
            <MoreHorizontal className="h-4 w-4" />
          </button>

          {menuOpen && (
            <div
              role="menu"
              className="ow-menu absolute right-0 top-[36px] z-50 w-60 max-w-[calc(100vw-64px)] rounded-lg border border-[#3a3a3a] bg-[#242424] p-1 shadow-2xl shadow-black/60 lg:top-[32px]"
            >
              <button
                type="button"
                role="menuitem"
                className="ow-menu-item"
                onClick={() => {
                  toggleBookmark(tab.path);
                  setMenuOpen(false);
                }}
              >
                {bookmarked ? (
                  <BookmarkCheck className="h-3.5 w-3.5 text-[#fbbf24]" />
                ) : (
                  <Bookmark className="h-3.5 w-3.5" />
                )}
                <span className="flex-1">
                  {bookmarked ? "Remove bookmark" : "Bookmark note"}
                </span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="ow-menu-item"
                disabled={tab.isNew}
                onClick={() => void handleCopyNoteLink()}
                title={
                  tab.isNew
                    ? "Save the note before copying a shareable link"
                    : "Copy a URL that opens this note directly"
                }
              >
                <Link2 className="h-3.5 w-3.5" />
                <span className="flex-1">Copy note link</span>
                <Copy className="h-3 w-3 text-[#666]" />
              </button>
              <button
                type="button"
                role="menuitem"
                className="ow-menu-item"
                onClick={() => void handleCopyWikilink()}
              >
                <Link2 className="h-3.5 w-3.5" />
                <span className="flex-1">Copy wikilink</span>
                <Copy className="h-3 w-3 text-[#666]" />
              </button>
              <button
                type="button"
                role="menuitem"
                className="ow-menu-item"
                disabled={renameDisabled}
                onClick={() => {
                  setMenuOpen(false);
                  openModal({ type: "rename", tabId: tab.id });
                }}
                title={
                  renameDisabled
                    ? tab.isNew
                      ? "Save the note before renaming it"
                      : dirty
                        ? "Save your changes before renaming this note"
                        : "Rename is unavailable right now"
                    : "Rename or move this note"
                }
              >
                <Pencil className="h-3.5 w-3.5" />
                <span className="flex-1">Rename / move…</span>
              </button>
              <div className="my-1 h-px bg-[#343434]" />
              <button
                type="button"
                role="menuitem"
                className="ow-menu-item ow-menu-item-danger"
                disabled={deleteDisabled}
                onClick={() => {
                  setMenuOpen(false);
                  void deleteTab(tab.id);
                }}
                title={
                  deleteDisabled
                    ? "This note cannot be deleted right now"
                    : "Delete this note from GitHub"
                }
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span className="flex-1">Delete note</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
