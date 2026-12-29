"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  AlertTriangle,
  Eye,
  EyeOff,
  File,
  FileWarning,
  Loader2,
  Lock,
  LockKeyhole,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { useVault } from "@/components/workspace/VaultProvider";
import { CodeMirrorEditor } from "@/components/editor/CodeMirrorEditor";
import { MarkdownPreview } from "@/components/markdown/MarkdownPreview";
import { SpreadsheetEditor } from "@/components/spreadsheet/SpreadsheetEditor";
import { cryptoErrorMessage } from "@/lib/crypto";
import { isExcelLiteFile } from "@/lib/excellite";
import { getEditorHandle } from "@/lib/editor-bridge";
import { displayFileName } from "@/lib/paths";
import { isTabReadable } from "@/lib/tabs";
import { cn, formatCount } from "@/lib/utils";
import type { SelectionVariant, Tab, TabJump } from "@/types/vault";

interface TabBodyProps {
  tab: Tab;
  active: boolean;
}

function normalizeHeadingText(value: string): string {
  return value.replace(/\s+/g, " ").trim().toLowerCase();
}

/**
 * Scroll the preview container to the rendered heading matching the jump's
 * text + occurrence. Falls back to matching the data-heading-index occurrence.
 */
function scrollPreviewToHeading(container: HTMLElement, jump: TabJump): boolean {
  if (jump.heading === undefined) return false;
  const headings = Array.from(
    container.querySelectorAll<HTMLElement>("h1, h2, h3, h4, h5, h6"),
  );
  if (headings.length === 0) return false;

  const wanted = normalizeHeadingText(jump.heading);
  const textMatches = headings.filter(
    (heading) => normalizeHeadingText(heading.textContent ?? "") === wanted,
  );
  const occurrence = Math.max(0, jump.occurrence ?? 0);
  const target = textMatches[occurrence] ?? textMatches[0] ?? headings[occurrence];
  if (!target) return false;

  const containerRect = container.getBoundingClientRect();
  const targetRect = target.getBoundingClientRect();
  const top = Math.max(
    0,
    container.scrollTop + (targetRect.top - containerRect.top) - 18,
  );
  container.scrollTo({ top, behavior: "smooth" });

  try {
    target.animate(
      [
        { backgroundColor: "rgba(124, 58, 237, 0.26)" },
        { backgroundColor: "rgba(124, 58, 237, 0)" },
      ],
      { duration: 1500, easing: "ease-out" },
    );
  } catch {
    // Web Animations API is unavailable in some environments; scrolling still works.
  }
  return true;
}

/** Loading, error, binary, locked and readable states for one open note. */
export function TabBody({ tab, active }: TabBodyProps) {
  const {
    viewMode,
    updateTabContent,
    setTabSelectionVariant,
    saveTab,
    lockTab,
    openFile,
  } = useVault();

  const previewRef = useRef<HTMLDivElement | null>(null);
  const appliedJumpRef = useRef<number | null>(null);

  const readable = isTabReadable(tab);
  const showEditor = readable && (viewMode === "edit" || viewMode === "split");
  const showPreview = readable && (viewMode === "reading" || viewMode === "split");

  /* --------------------------- Jumps (line/heading) ---------------------- */
  useEffect(() => {
    if (!active || !readable) return;
    const jump = tab.jump;
    if (!jump || appliedJumpRef.current === jump.nonce) return;

    // Let a newly-mounted editor or preview commit before applying the jump.
    const raf = requestAnimationFrame(() => {
      let applied = false;

      if (jump.line !== undefined && (viewMode === "edit" || viewMode === "split")) {
        const handle = getEditorHandle(tab.id);
        if (handle) {
          handle.jumpToLine(jump.line);
          applied = true;
        }
      }
      if (
        jump.heading !== undefined &&
        previewRef.current &&
        (viewMode === "reading" || viewMode === "split")
      ) {
        if (scrollPreviewToHeading(previewRef.current, jump)) applied = true;
      }

      if (applied) appliedJumpRef.current = jump.nonce;
    });

    return () => cancelAnimationFrame(raf);
  }, [active, readable, tab.id, tab.jump, tab.unlocked, viewMode]);

  const handleChange = (value: string) => {
    updateTabContent(tab.id, value);
  };

  const handleVariantChange = (variant: SelectionVariant) => {
    setTabSelectionVariant(tab.id, variant);
  };

  let content: React.ReactNode;

  if (tab.loading) {
    content = (
      <div className="flex h-full flex-col items-center justify-center gap-3 bg-[#181818] px-6 text-center">
        <Loader2 className="h-6 w-6 animate-spin text-[#a78bfa]" />
        <div>
          <p className="text-[13px] text-[#cfcfcf]">Loading note…</p>
          <p className="mt-1 max-w-full truncate font-mono text-[11.5px] text-[#777]">
            {tab.path}
          </p>
        </div>
      </div>
    );
  } else if (tab.error) {
    content = (
      <div className="flex h-full flex-col items-center justify-center gap-4 bg-[#181818] px-6 text-center">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#4a2a2a] bg-[#2a1818]">
          <FileWarning className="h-5 w-5 text-[#f87171]" />
        </div>
        <div className="max-w-md">
          <h2 className="text-[15px] font-semibold text-[#f0f0f0]">
            Could not open this note
          </h2>
          <p className="mt-1.5 break-words text-[12.5px] leading-relaxed text-[#a8a8a8]">
            {tab.error}
          </p>
          <p className="mt-2 break-all font-mono text-[11px] text-[#6f6f6f]">{tab.path}</p>
        </div>
        <button
          type="button"
          className="ow-btn ow-btn-primary"
          onClick={() => void openFile(tab.path)}
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Try again
        </button>
      </div>
    );
  } else if (tab.binary) {
    content = (
      <div className="flex h-full flex-col items-center justify-center gap-4 bg-[#181818] px-6 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-[#303030] bg-[#222]">
          <File className="h-5 w-5 text-[#9a9a9a]" />
        </div>
        <div className="max-w-md">
          <h2 className="text-[15px] font-semibold text-[#f0f0f0]">Binary file</h2>
          <p className="mt-1.5 text-[12.5px] leading-relaxed text-[#9c9c9c]">
            This file is not UTF-8 text, so it cannot be opened in the note
            editor. Its contents were left untouched on GitHub.
          </p>
          <div className="mt-3 rounded-lg border border-[#2d2d2d] bg-[#141414] px-3 py-2.5 text-left">
            <div className="break-all font-mono text-[11.5px] text-[#c9c9c9]">
              {tab.path}
            </div>
            {tab.size !== undefined && (
              <div className="mt-1 text-[11px] text-[#777]">
                {formatCount(tab.size)} bytes
              </div>
            )}
          </div>
        </div>
      </div>
    );
  } else if (tab.kind === "encrypted" && !tab.unlocked) {
    content = <LockedNote tab={tab} />;
  } else {
    // Readable: plain text or an unlocked encrypted note.
    const isSpreadsheet = tab.kind === "text" && isExcelLiteFile(tab.path, tab.content);
    content = (
      <div className="flex h-full min-h-0 flex-col bg-[#181818]">
        {tab.kind === "encrypted" && (
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[#2b2440] bg-[#1d1929] px-3 py-1.5">
            <div className="flex min-w-0 items-center gap-2 text-[11.5px] text-[#c9bdf0]">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#86efac]" />
              <span className="truncate">
                Decrypted in memory — Lock note when done
              </span>
            </div>
            <button
              type="button"
              onClick={() => void lockTab(tab.id)}
              disabled={tab.saving}
              className="flex h-6 shrink-0 items-center gap-1 rounded-md border border-[#4a3d78] bg-[#2b2244] px-2 text-[11px] font-medium text-[#ded4ff] transition-colors hover:bg-[#372b58] disabled:cursor-not-allowed disabled:opacity-50"
              title="Wipe the decrypted text and password from memory and lock this note"
            >
              {tab.saving ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Lock className="h-3 w-3" />
              )}
              Lock note
            </button>
          </div>
        )}

        {tab.saveError && (
          <div
            className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b border-[#4f2929] bg-[#281919] px-3 py-2 text-[12px] text-[#fbcaca]"
            role="alert"
          >
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#f87171]" />
            <span className="min-w-0 flex-1 break-words">
              <strong className="font-medium">Save failed:</strong> {tab.saveError}
            </span>
            <button
              type="button"
              onClick={() => void saveTab(tab.id)}
              disabled={tab.saving}
              className="rounded border border-[#6b3535] bg-[#3a2020] px-2 py-0.5 text-[11px] font-medium text-[#ffdada] transition-colors hover:bg-[#4a2828] disabled:opacity-50"
            >
              Retry save
            </button>
          </div>
        )}

        {isSpreadsheet ? (
          <div className="min-h-0 min-w-0 flex-1 overflow-hidden bg-[#181818]">
            <SpreadsheetEditor
              tabId={tab.id}
              path={tab.path}
              content={tab.content}
              onChange={handleChange}
            />
          </div>
        ) : (
        <div
          className={cn(
            "min-h-0 flex-1",
            viewMode === "split" ? "flex flex-col lg:flex-row" : "flex",
          )}
        >
          {showEditor && (
            <div
              className={cn(
                "min-h-0 min-w-0 flex-1 overflow-hidden bg-[#1e1e1e]",
                viewMode === "split" && "border-b border-[#2a2a2a] lg:border-b-0 lg:border-r",
              )}
            >
              <CodeMirrorEditor
                tabId={tab.id}
                value={tab.content}
                onChange={handleChange}
                onVariantChange={handleVariantChange}
                autoFocus={tab.isNew}
                ariaLabel={`Markdown editor for ${tab.path}`}
              />
            </div>
          )}

          {showPreview && (
            <div
              ref={previewRef}
              className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden bg-[#181818]"
              data-preview-tab={tab.id}
            >
              {tab.content.trim().length > 0 ? (
                <MarkdownPreview content={tab.content} currentPath={tab.path} />
              ) : (
                <div className="flex h-full min-h-[220px] flex-col items-center justify-center gap-2 px-6 text-center text-[#6e6e6e]">
                  <Eye className="h-5 w-5 opacity-60" />
                  <p className="text-[12.5px]">Nothing to preview yet.</p>
                  <p className="max-w-xs text-[11.5px] leading-relaxed">
                    Switch to Edit and start writing Markdown, wikilinks, callouts
                    or Mermaid diagrams.
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
        )}
      </div>
    );
  }

  return (
    <div
      className={cn(
        "h-full min-h-0 w-full flex-col",
        active ? "flex" : "hidden",
      )}
      data-tab-body={tab.id}
      aria-hidden={!active}
    >
      {content}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*                         Locked encrypted note                             */
/* -------------------------------------------------------------------------- */

function LockedNote({ tab }: { tab: Tab }) {
  const { unlockTab } = useVault();
  const inputId = useId();
  const errorId = useId();
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleUnlock = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    if (!password) {
      setError("Enter the password to decrypt this note.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await unlockTab(tab.id, password);
      setPassword("");
      setShowPassword(false);
      // The unlocked plaintext (and in-memory password) now live in the tab.
      setBusy(false);
    } catch (caught) {
      setBusy(false);
      setPassword("");
      setError(cryptoErrorMessage(caught));
    }
  };

  return (
    <div className="flex h-full items-center justify-center overflow-y-auto bg-[#181818] px-4 py-8">
      <div className="w-full max-w-[400px]">
        <div className="rounded-2xl border border-[#302b42] bg-[#1b1b1f] p-6 shadow-2xl shadow-black/40">
          <div className="flex flex-col items-center text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-[#44386f] bg-gradient-to-b from-[#2d2547] to-[#211b35] shadow-inner shadow-black/40">
              <LockKeyhole className="h-6 w-6 text-[#b8a4ff]" />
            </div>
            <h2 className="mt-4 max-w-full truncate text-[17px] font-semibold text-[#f2f2f2]">
              {displayFileName(tab.path)}
            </h2>
            <div className="mt-1 flex max-w-full items-center gap-1.5 text-[11px] text-[#8b83a3]">
              <span className="rounded border border-[#3d345e] bg-[#241e37] px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[#b8a4ff]">
                .mdenc
              </span>
              <span className="truncate font-mono">{tab.path}</span>
            </div>
          </div>

          <p className="mt-4 text-center text-[12.5px] leading-relaxed text-[#a3a3a3]">
            This note is encrypted end-to-end in your browser with AES-256-GCM.
            Enter its password to decrypt it in memory.
          </p>

          <form onSubmit={(event) => void handleUnlock(event)} className="mt-5 space-y-3" noValidate>
            <label htmlFor={inputId} className="ow-label">
              Note password
            </label>
            <div className="relative">
              <input
                id={inputId}
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(event) => {
                  setPassword(event.target.value);
                  if (error) setError(null);
                }}
                placeholder="Enter password to unlock"
                className="ow-input h-10 pr-10 text-[13px]"
                autoFocus
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                maxLength={512}
                disabled={busy}
                aria-invalid={Boolean(error)}
                aria-describedby={error ? errorId : undefined}
              />
              <button
                type="button"
                onClick={() => setShowPassword((value) => !value)}
                className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded text-[#8a8a8a] transition-colors hover:bg-[#2f2f2f] hover:text-[#e0e0e0]"
                title={showPassword ? "Hide password" : "Show password"}
                aria-label={showPassword ? "Hide password" : "Show password"}
                tabIndex={-1}
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>

            {error && (
              <div id={errorId} className="ow-error" role="alert">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button type="submit" className="ow-btn ow-btn-primary h-10 w-full" disabled={busy}>
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <LockKeyhole className="h-4 w-4" />
              )}
              {busy ? "Decrypting…" : "Unlock note"}
            </button>
          </form>

          <p className="mt-4 text-center text-[11px] leading-relaxed text-[#777]">
            Decryption happens locally with PBKDF2-SHA256 (200,000 iterations).
            The password is kept only in memory while the note is open and is
            wiped when you lock the note, switch it, or close the tab.
          </p>
        </div>
        <p className="mt-3 text-center text-[11px] text-[#666]">
          The encrypted payload is never displayed as text.
        </p>
      </div>
    </div>
  );
}
