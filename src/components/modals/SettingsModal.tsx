"use client";

import {
  AlertTriangle,
  Check,
  FileText,
  Folder,
  Loader2,
  LockKeyhole,
  RefreshCw,
  Settings,
  ShieldCheck,
} from "lucide-react";
import { useVault } from "@/components/workspace/VaultProvider";
import { Modal } from "./Modal";

const SHORTCUTS: Array<{ keys: string[]; label: string }> = [
  { keys: ["Ctrl/⌘", "O"], label: "Quick switcher (fuzzy note search)" },
  { keys: ["Ctrl/⌘", "Shift", "F"], label: "Global search" },
  { keys: ["Ctrl/⌘", "S"], label: "Save / commit the active note" },
  { keys: ["Ctrl/⌘", "E"], label: "Toggle Edit ↔ Reading view" },
  { keys: ["Ctrl/⌘", "\\"], label: "Toggle the left sidebar" },
];

function formatFetchedAt(iso: string | undefined): string {
  if (!iso) return "Not synced yet";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Unknown";
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

export function SettingsModal() {
  const {
    closeModal,
    meta,
    tree,
    treeError,
    treeRefreshing,
    treeLoading,
    syncVault,
    user,
    files,
    tabs,
  } = useVault();

  return (
    <Modal
      title="Settings & vault sync"
      description="Connection details, encryption guarantees and keyboard shortcuts."
      icon={<Settings className="h-4 w-4" />}
      onClose={closeModal}
      size="lg"
    >
      <div className="space-y-4">
        {/* Vault repository + sync */}
        <section className="rounded-xl border border-[#2f2f2f] bg-[#1a1a1a] p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="flex items-center gap-2 text-[12.5px] font-semibold text-[#e8e8e8]">
                <Folder className="h-3.5 w-3.5 text-[#a78bfa]" />
                Vault repository
              </h3>
              <div className="mt-2 space-y-1 text-[12px] text-[#a8a8a8]">
                <div className="break-all font-mono text-[#d8d0ff]">
                  {meta ? `${meta.owner}/${meta.repo}` : "Not configured or not loaded yet"}
                </div>
                <div>
                  Branch: <span className="font-mono text-[#cfcfcf]">{meta?.branch ?? "—"}</span>
                  <span className="mx-2 text-[#444]">·</span>
                  {files.length} visible file{files.length === 1 ? "" : "s"}
                  <span className="mx-2 text-[#444]">·</span>
                  {tabs.length} open tab{tabs.length === 1 ? "" : "s"}
                </div>
                <div className="text-[11px] text-[#7f7f7f]">
                  Last synced {formatFetchedAt(tree?.fetchedAt)}
                  {tree?.truncated ? " · tree truncated by GitHub" : ""}
                </div>
              </div>
            </div>
            <button
              type="button"
              className="ow-btn ow-btn-primary shrink-0"
              onClick={() => void syncVault()}
              disabled={treeRefreshing || treeLoading}
              title="Bypass caches and reload the vault tree from GitHub"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${treeRefreshing ? "animate-spin" : ""}`} />
              {treeRefreshing ? "Syncing…" : "Refresh from GitHub"}
            </button>
          </div>
          {treeError && (
            <div className="ow-error mt-3" role="alert">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{treeError}</span>
            </div>
          )}
          <p className="mt-3 text-[11px] leading-relaxed text-[#7f7f7f]">
            Every save, rename, delete and folder creation is committed directly to
            this repository on GitHub. Refresh bypasses the short server tree cache
            and asks GitHub for the latest tree.
          </p>
        </section>

        {/* Account */}
        <section className="rounded-xl border border-[#2f2f2f] bg-[#1a1a1a] p-4">
          <h3 className="text-[12.5px] font-semibold text-[#e8e8e8]">Signed-in account</h3>
          <div className="mt-3 flex items-center gap-3">
            {user.image ? (
              <img
                src={user.image}
                alt=""
                className="h-9 w-9 rounded-full border border-[#3a3a3a] bg-[#262626]"
                referrerPolicy="no-referrer"
              />
            ) : (
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[#2a2342] text-sm font-semibold text-[#c4b5fd]">
                {(user.name || user.login || "?").slice(0, 1).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <div className="truncate text-[13px] font-medium text-[#e5e5e5]">
                {user.name || user.login}
              </div>
              <div className="truncate text-[11.5px] text-[#8a8a8a]">
                @{user.login} · allowed vault account
              </div>
            </div>
          </div>
          <p className="mt-3 text-[11px] leading-relaxed text-[#7f7f7f]">
            Access is limited to ALLOWED_GITHUB_USERNAME. The GitHub access token
            lives only inside the encrypted, HttpOnly Auth.js session cookie and is
            read server-side by API routes — it is never exposed to the browser UI.
          </p>
        </section>

        {/* Encryption */}
        <section className="rounded-xl border border-[#342b52] bg-[#191622] p-4">
          <h3 className="flex items-center gap-2 text-[12.5px] font-semibold text-[#e8e8e8]">
            <ShieldCheck className="h-3.5 w-3.5 text-[#86efac]" />
            Zero-knowledge encryption
          </h3>
          <ul className="mt-2.5 space-y-1.5 text-[12px] leading-relaxed text-[#aaa3b8]">
            <li className="flex items-start gap-2">
              <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#86efac]" />
              <span>
                <strong className="font-medium text-[#d8d4e3]">AES-256-GCM</strong> with a fresh
                16-byte random salt and 12-byte random IV on every save.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#86efac]" />
              <span>
                Key derived with <strong className="font-medium text-[#d8d4e3]">PBKDF2-HMAC-SHA256</strong>{" "}
                (200,000 iterations) using the browser Web Crypto API.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#86efac]" />
              <span>
                Passwords and plaintext never leave this browser and are never written
                to localStorage, cookies, URLs or server logs. Locking a{" "}
                <code className="rounded bg-[#2a2438] px-1 py-0.5 font-mono text-[11px] text-[#c4b5fd]">
                  .mdenc
                </code>{" "}
                note wipes decrypted text from memory.
              </span>
            </li>
          </ul>
          <p className="mt-2.5 flex items-start gap-2 text-[11px] leading-relaxed text-[#8e86a0]">
            <LockKeyhole className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#a78bfa]" />
            Losing an encrypted note&apos;s password means the note cannot be recovered —
            there is no server-side key or recovery path.
          </p>
        </section>

        {/* Shortcuts */}
        <section className="rounded-xl border border-[#2f2f2f] bg-[#1a1a1a] p-4">
          <h3 className="flex items-center gap-2 text-[12.5px] font-semibold text-[#e8e8e8]">
            <FileText className="h-3.5 w-3.5 text-[#a78bfa]" />
            Keyboard shortcuts
          </h3>
          <ul className="mt-2.5 grid gap-1.5 sm:grid-cols-2">
            {SHORTCUTS.map((shortcut) => (
              <li
                key={shortcut.label}
                className="flex items-center justify-between gap-3 rounded-md px-1.5 py-1.5 text-[12px] text-[#b0b0b0]"
              >
                <span className="min-w-0">{shortcut.label}</span>
                <span className="flex shrink-0 items-center gap-1">
                  {shortcut.keys.map((key) => (
                    <kbd key={key} className="ow-kbd">
                      {key}
                    </kbd>
                  ))}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[11px] leading-relaxed text-[#7f7f7f]">
            On macOS use ⌘ in place of Ctrl (⌘O, ⌘S, ⌘E, ⌘\\ and ⇧⌘F). Shortcuts are
            paused while a dialog is open.
          </p>
        </section>
      </div>

      <div className="mt-5 flex items-center justify-between gap-3">
        <span className="text-[11px] text-[#6f6f6f]">Obsidian Web · private GitHub vault</span>
        <button type="button" className="ow-btn ow-btn-secondary" onClick={closeModal}>
          Done
        </button>
      </div>
      {treeLoading && !tree && (
        <Loader2 className="sr-only animate-spin" aria-hidden="true" />
      )}
    </Modal>
  );
}
