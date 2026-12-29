"use client";

import { useMemo, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  Eye,
  EyeOff,
  FilePlus,
  LockKeyhole,
} from "lucide-react";
import { useVault } from "@/components/workspace/VaultProvider";
import { errorMessage } from "@/lib/api-client";
import { NOTE_EXTENSION, ENCRYPTED_EXTENSION } from "@/lib/constants";
import { MIN_PASSWORD_LENGTH } from "@/lib/crypto";
import {
  ensureExtension,
  findFolder,
  getParentDir,
  joinPath,
  validateVaultPath,
} from "@/lib/paths";
import { Modal } from "./Modal";

interface NewNoteModalProps {
  encrypted: boolean;
  initialName?: string;
  initialFolder?: string;
}

/** Create note dialog: chooses a path and (for .mdenc) an in-memory password. */
export function NewNoteModal({ encrypted, initialName, initialFolder }: NewNoteModalProps) {
  const { closeModal, createNewNote, files, fileTree, tabs } = useVault();
  const [name, setName] = useState(initialName ?? "");
  const [folder, setFolder] = useState(initialFolder ?? "");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const previewPath = useMemo(() => {
    const trimmedName = name.trim();
    const trimmedFolder = folder.trim().replace(/^\/+|\/+$/g, "");
    if (!trimmedName) return "";
    let fileName: string;
    if (encrypted) {
      if (/\.md$/i.test(trimmedName)) return "";
      fileName = ensureExtension(trimmedName, ENCRYPTED_EXTENSION);
    } else {
      if (/\.mdenc$/i.test(trimmedName)) return "";
      const base = trimmedName.replace(/\.md$/i, "");
      if (!base) return "";
      fileName = `${base}${NOTE_EXTENSION}`;
    }
    return trimmedFolder ? joinPath(trimmedFolder, fileName) : fileName;
  }, [encrypted, folder, name]);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);

    const trimmedName = name.trim();
    const trimmedFolder = folder.trim().replace(/^\/+|\/+$/g, "");
    if (!trimmedName) {
      setError("Enter a note name.");
      return;
    }
    if (trimmedName.includes("/") || trimmedName.includes("\\")) {
      setError("Note names cannot contain slashes. Use the Folder field for folders.");
      return;
    }

    let fileName: string;
    if (encrypted) {
      if (/\.md$/i.test(trimmedName)) {
        setError("Encrypted notes use the .mdenc extension, not .md.");
        return;
      }
      fileName = ensureExtension(trimmedName, ENCRYPTED_EXTENSION);
    } else {
      if (/\.mdenc$/i.test(trimmedName)) {
        setError("To create an encrypted note, use 'New encrypted note' instead.");
        return;
      }
      const base = trimmedName.replace(/\.md$/i, "");
      if (!base) {
        setError("Enter a note name.");
        return;
      }
      fileName = `${base}${NOTE_EXTENSION}`;
    }

    const candidatePath = trimmedFolder ? joinPath(trimmedFolder, fileName) : fileName;
    const validated = validateVaultPath(candidatePath);
    if (!validated.ok) {
      setError(validated.error);
      return;
    }
    const finalPath = validated.path;
    const lowerPath = finalPath.toLowerCase();

    if (
      files.some((file) => file.path.toLowerCase() === lowerPath) ||
      tabs.some((tab) => tab.path.toLowerCase() === lowerPath)
    ) {
      setError(`"${finalPath}" already exists in the vault or in an open tab.`);
      return;
    }
    if (findFolder(fileTree, finalPath)) {
      setError("A folder already exists at that path.");
      return;
    }

    if (encrypted) {
      if (password.length < MIN_PASSWORD_LENGTH) {
        setError(`Use a password of at least ${MIN_PASSWORD_LENGTH} characters.`);
        return;
      }
      if (password !== confirmPassword) {
        setError("The passwords do not match.");
        return;
      }
    }

    try {
      createNewNote({ path: finalPath, encrypted, password: encrypted ? password : "" });
      closeModal();
    } catch (caught) {
      setError(errorMessage(caught, "Could not create this note."));
    }
  };

  const parent = previewPath ? getParentDir(previewPath) : "";

  return (
    <Modal
      title={encrypted ? "New encrypted note" : "New note"}
      description={
        encrypted
          ? "Encrypted in your browser before it is committed to GitHub."
          : "Saved as Markdown in your vault. Name it .sheet.md for an Excel Lite spreadsheet. Commit with Ctrl/⌘+S."
      }
      icon={encrypted ? <LockKeyhole className="h-4 w-4" /> : <FilePlus className="h-4 w-4" />}
      onClose={closeModal}
    >
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <label className="block">
          <span className="ow-label">Name</span>
          <input
            type="text"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={encrypted ? "My secret note" : "My note or Budget.sheet"}
            className="ow-input"
            autoFocus
            spellCheck={false}
            autoComplete="off"
            aria-invalid={Boolean(error)}
          />
        </label>

        <label className="block">
          <span className="ow-label">Folder</span>
          <input
            type="text"
            value={folder}
            onChange={(event) => setFolder(event.target.value)}
            placeholder="Vault root (or e.g. Projects/2026)"
            className="ow-input"
            spellCheck={false}
            autoComplete="off"
          />
          <span className="mt-1.5 block text-[11px] leading-relaxed text-[#7f7f7f]">
            Optional. Use forward slashes for nested folders; folders are created
            automatically when you save.
          </span>
        </label>

        <div className="rounded-lg border border-[#2f2f2f] bg-[#181818] px-3 py-2.5">
          <div className="text-[10.5px] font-medium uppercase tracking-wider text-[#777]">
            Path preview
          </div>
          <div className="mt-1 flex items-center gap-2 font-mono text-[12px] text-[#d8d0ff]">
            {encrypted && <LockKeyhole className="h-3.5 w-3.5 shrink-0 text-[#a78bfa]" />}
            <span className="truncate" title={previewPath || undefined}>
              {previewPath || "Enter a name…"}
            </span>
          </div>
          {parent && (
            <div className="mt-1 truncate text-[11px] text-[#777]">Folder: {parent}</div>
          )}
        </div>

        {encrypted && (
          <div className="space-y-3 rounded-lg border border-[#342b52] bg-[#1b1728] p-3.5">
            <label className="block">
              <span className="ow-label">Password</span>
              <div className="relative">
                <input
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder={`At least ${MIN_PASSWORD_LENGTH} characters`}
                  className="ow-input pr-10"
                  autoComplete="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  maxLength={512}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((value) => !value)}
                  className="absolute right-1 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded text-[#8a8a8a] hover:bg-[#2a2a2a] hover:text-[#dadada]"
                  title={showPassword ? "Hide password" : "Show password"}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  tabIndex={-1}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </label>

            <label className="block">
              <span className="ow-label">Confirm password</span>
              <input
                type={showPassword ? "text" : "password"}
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                placeholder="Type the password again"
                className="ow-input"
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                maxLength={512}
              />
            </label>

            <p className="text-[11px] leading-relaxed text-[#a39aad]">
              AES-256-GCM with a fresh random salt and IV, key derived via
              PBKDF2-SHA256 ({MIN_PASSWORD_LENGTH}+ characters required here, 200,000
              iterations). The password never leaves this browser and is not saved
              anywhere. If you forget it, the note cannot be recovered.
            </p>
          </div>
        )}

        {error && (
          <div className="ow-error" role="alert">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="ow-btn ow-btn-secondary" onClick={closeModal}>
            Cancel
          </button>
          <button type="submit" className="ow-btn ow-btn-primary">
            {encrypted ? <LockKeyhole className="h-3.5 w-3.5" /> : <FilePlus className="h-3.5 w-3.5" />}
            Create note
          </button>
        </div>
      </form>
    </Modal>
  );
}
