"use client";

import { AlertTriangle, CheckCircle2, Info, X } from "lucide-react";
import { useVault } from "@/components/workspace/VaultProvider";
import { cn } from "@/lib/utils";
import type { ToastVariant } from "@/types/vault";

const VARIANT_STYLES: Record<ToastVariant, string> = {
  info: "border-[#3a3452] bg-[#211d2d] text-[#e2dcf3]",
  success: "border-[#254a36] bg-[#16251d] text-[#d3f5df]",
  error: "border-[#5a2a2a] bg-[#2a1818] text-[#fbd5d5]",
};

const VARIANT_ICON_STYLES: Record<ToastVariant, string> = {
  info: "text-[#a78bfa]",
  success: "text-[#4ade80]",
  error: "text-[#f87171]",
};

function ToastIcon({ variant }: { variant: ToastVariant }) {
  if (variant === "success") return <CheckCircle2 className="h-4 w-4" />;
  if (variant === "error") return <AlertTriangle className="h-4 w-4" />;
  return <Info className="h-4 w-4" />;
}

/** Fixed top-right toast stack driven by the vault provider. */
export function Toasts() {
  const { toasts, dismissToast } = useVault();

  if (toasts.length === 0) return null;

  return (
    <div
      className="ow-toast-stack pointer-events-none fixed right-3 top-3 z-[90] flex w-[min(360px,calc(100vw-24px))] flex-col gap-2"
      aria-live="polite"
      aria-atomic="false"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role={toast.variant === "error" ? "alert" : "status"}
          className={cn(
            "ow-toast pointer-events-auto flex items-start gap-2.5 rounded-lg border px-3 py-2.5 shadow-xl shadow-black/45 backdrop-blur-sm",
            VARIANT_STYLES[toast.variant],
          )}
        >
          <span className={cn("mt-0.5 shrink-0", VARIANT_ICON_STYLES[toast.variant])}>
            <ToastIcon variant={toast.variant} />
          </span>
          <p className="min-w-0 flex-1 break-words text-[12.5px] leading-relaxed">
            {toast.message}
          </p>
          <button
            type="button"
            onClick={() => dismissToast(toast.id)}
            className="-mr-0.5 -mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded text-current/60 transition-colors hover:bg-white/10 hover:text-current"
            aria-label="Dismiss notification"
            title="Dismiss"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
