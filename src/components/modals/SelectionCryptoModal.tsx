"use client";

import { useState, type FormEvent } from "react";
import { AlertTriangle, Eye, EyeOff, LockKeyhole, Lock } from "lucide-react";
import { useVault } from "@/components/workspace/VaultProvider";
import { errorMessage } from "@/lib/api-client";
import { MIN_PASSWORD_LENGTH } from "@/lib/crypto";
import { Modal } from "./Modal";

interface SelectionCryptoModalProps {
  tabId: string;
  action: "encrypt" | "decrypt";
}

/**
 * Encrypt the selected editor text into a fenced `mdenc` block, or decrypt the
 * `mdenc` block containing the cursor. The password is used once in memory and
 * never stored or transmitted.
 */
export function SelectionCryptoModal({ tabId, action }: SelectionCryptoModalProps) {
  const { closeModal, applySelectionCrypto } = useVault();
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const encrypting = action === "encrypt";

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    if (!password) {
      setError("Enter a password.");
      return;
    }
    if (encrypting && password.length < MIN_PASSWORD_LENGTH) {
      setError(`Use a password of at least ${MIN_PASSWORD_LENGTH} characters.`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await applySelectionCrypto(tabId, action, password);
      setPassword("");
      closeModal();
    } catch (caught) {
      setError(errorMessage(caught, "Encryption operation failed."));
      setBusy(false);
    }
  };

  return (
    <Modal
      title={encrypting ? "Encrypt selected text" : "Decrypt encrypted snippet"}
      description={
        encrypting
          ? "The selected text is replaced with a password-protected mdenc code block."
          : "The mdenc block at the cursor is replaced with its decrypted plaintext in the editor."
      }
      icon={<LockKeyhole className="h-4 w-4" />}
      onClose={closeModal}
      size="sm"
    >
      <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4" noValidate>
        <label className="block">
          <span className="ow-label">{encrypting ? "New password" : "Snippet password"}</span>
          <div className="relative">
            <input
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder={encrypting ? `At least ${MIN_PASSWORD_LENGTH} characters` : "Password for this block"}
              className="ow-input pr-10"
              autoFocus
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              disabled={busy}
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

        <div className="flex items-start gap-2 rounded-lg border border-[#2f2f2f] bg-[#181818] px-3 py-2.5 text-[11.5px] leading-relaxed text-[#969696]">
          {encrypting ? (
            <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#a78bfa]" />
          ) : (
            <LockKeyhole className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#86efac]" />
          )}
          <span>
            {encrypting
              ? "AES-256-GCM with PBKDF2-SHA256 (200,000 iterations), a fresh random salt and IV. The password is used only for this operation and is not stored."
              : "Decryption happens locally in this browser. After decrypting, the text is visible in the editor until you undo it or lock the note."}
          </span>
        </div>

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
            <LockKeyhole className="h-3.5 w-3.5" />
            {busy ? (encrypting ? "Encrypting…" : "Decrypting…") : encrypting ? "Encrypt" : "Decrypt"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
