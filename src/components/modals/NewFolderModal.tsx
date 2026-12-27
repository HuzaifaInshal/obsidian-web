"use client";

import { useState, type FormEvent } from "react";
import { AlertTriangle, FolderPlus } from "lucide-react";
import { useVault } from "@/components/workspace/VaultProvider";
import { errorMessage } from "@/lib/api-client";
import { findFolder, validateVaultPath } from "@/lib/paths";
import { Modal } from "./Modal";

interface NewFolderModalProps {
  initialFolder?: string;
}

/** Creates an (initially empty) folder by committing a hidden `.gitkeep`. */
export function NewFolderModal({ initialFolder }: NewFolderModalProps) {
  const { closeModal, createFolder, files, fileTree } = useVault();
  const [folder, setFolder] = useState(
    initialFolder ? `${initialFolder.replace(/\/+$/g, "")}/` : "",
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setError(null);

    const trimmed = folder.trim().replace(/^\/+|\/+$/g, "");
    if (!trimmed) {
      setError("Enter a folder path.");
      return;
    }
    const validated = validateVaultPath(trimmed);
    if (!validated.ok) {
      setError(validated.error);
      return;
    }
    const path = validated.path;
    const lower = path.toLowerCase();
    if (findFolder(fileTree, path)) {
      setError("That folder already exists.");
      return;
    }
    if (
      files.some(
        (file) => file.path.toLowerCase() === lower || file.path.toLowerCase().startsWith(`${lower}/`),
      )
    ) {
      setError("A folder or file already exists at that path.");
      return;
    }

    setBusy(true);
    try {
      await createFolder(path);
      closeModal();
    } catch (caught) {
      setError(errorMessage(caught, "Could not create this folder."));
      setBusy(false);
    }
  };

  return (
    <Modal
      title="New folder"
      description="Folders keep your vault organized. An empty folder is kept in Git with a hidden .gitkeep file."
      icon={<FolderPlus className="h-4 w-4" />}
      onClose={closeModal}
    >
      <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4" noValidate>
        <label className="block">
          <span className="ow-label">Folder path</span>
          <input
            type="text"
            value={folder}
            onChange={(event) => setFolder(event.target.value)}
            placeholder="e.g. Projects/2026"
            className="ow-input"
            autoFocus
            spellCheck={false}
            autoComplete="off"
            disabled={busy}
          />
          <span className="mt-1.5 block text-[11px] leading-relaxed text-[#7f7f7f]">
            Nested paths are created automatically. The folder is committed to
            GitHub immediately.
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
            <FolderPlus className="h-3.5 w-3.5" />
            {busy ? "Creating…" : "Create folder"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
