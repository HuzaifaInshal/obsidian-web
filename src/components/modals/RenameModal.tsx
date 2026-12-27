"use client";

import { useState, type FormEvent } from "react";
import { AlertTriangle, Pencil } from "lucide-react";
import { useVault } from "@/components/workspace/VaultProvider";
import { errorMessage } from "@/lib/api-client";
import { Modal } from "./Modal";

interface RenameModalProps {
  tabId: string;
}

/**
 * Rename/move dialog. Commits the file at its new path and deletes the old
 * path, so the tab stays open with the same content and history.
 */
export function RenameModal({ tabId }: RenameModalProps) {
  const { closeModal, renameTab, tabs } = useVault();
  const tab = tabs.find((candidate) => candidate.id === tabId);
  const [newPath, setNewPath] = useState(tab?.path ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!tab) {
    return (
      <Modal title="Rename note" onClose={closeModal} size="sm">
        <p className="text-[13px] text-[#b0b0b0]">This note is no longer open.</p>
        <div className="mt-4 flex justify-end">
          <button type="button" className="ow-btn ow-btn-secondary" onClick={closeModal}>
            Close
          </button>
        </div>
      </Modal>
    );
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setError(null);
    setBusy(true);
    try {
      await renameTab(tabId, newPath);
      closeModal();
    } catch (caught) {
      setError(errorMessage(caught, "Could not rename this note."));
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Rename or move note"
      description="The note is recreated at the new path and the old path is deleted from GitHub."
      icon={<Pencil className="h-4 w-4" />}
      onClose={closeModal}
    >
      <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4" noValidate>
        <div className="rounded-lg border border-[#2f2f2f] bg-[#181818] px-3 py-2.5 text-[12px] text-[#a8a8a8]">
          <div className="text-[10.5px] font-medium uppercase tracking-wider text-[#777]">
            Current path
          </div>
          <div className="mt-1 break-all font-mono text-[12px] text-[#cfcfcf]">{tab.path}</div>
        </div>

        <label className="block">
          <span className="ow-label">New path</span>
          <input
            type="text"
            value={newPath}
            onChange={(event) => setNewPath(event.target.value)}
            placeholder={tab.kind === "encrypted" ? "Notes/New name.mdenc" : "Notes/New name.md"}
            className="ow-input font-mono text-[12.5px]"
            autoFocus
            spellCheck={false}
            autoComplete="off"
            disabled={busy}
          />
          <span className="mt-1.5 block text-[11px] leading-relaxed text-[#7f7f7f]">
            Include the full path and extension.{" "}
            {tab.kind === "encrypted"
              ? "Encrypted notes must keep the .mdenc extension."
              : "Markdown notes normally end with .md."}{" "}
            Use forward slashes to move the note into another folder.
          </span>
        </label>

        {error && (
          <div className="ow-error" role="alert">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="ow-btn ow-btn-secondary" onClick={closeModal} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className="ow-btn ow-btn-primary" disabled={busy}>
            <Pencil className="h-3.5 w-3.5" />
            {busy ? "Renaming…" : "Rename note"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
