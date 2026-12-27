"use client";

import { AlertTriangle } from "lucide-react";
import { useVault } from "@/components/workspace/VaultProvider";
import { Modal } from "./Modal";

/** Promise-based confirmation dialog rendered by the workspace shell. */
export function ConfirmDialog() {
  const { confirmOptions, settleConfirm } = useVault();
  if (!confirmOptions) return null;

  const {
    title,
    message,
    confirmLabel = "Confirm",
    cancelLabel = "Cancel",
    danger = false,
  } = confirmOptions;

  return (
    <Modal
      title={title}
      onClose={() => settleConfirm(false)}
      size="sm"
      zClassName="z-[85]"
      icon={danger ? <AlertTriangle className="h-4 w-4 text-[#f59e0b]" /> : undefined}
    >
      <p className="whitespace-pre-line text-[13px] leading-relaxed text-[#bdbdbd]">{message}</p>
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" className="ow-btn ow-btn-secondary" onClick={() => settleConfirm(false)}>
          {cancelLabel}
        </button>
        <button
          type="button"
          autoFocus
          className={danger ? "ow-btn ow-btn-danger" : "ow-btn ow-btn-primary"}
          onClick={() => settleConfirm(true)}
        >
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}
