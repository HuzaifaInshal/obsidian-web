"use client";

import { useEffect } from "react";

/**
 * Registers the offline-capable service worker (`public/sw.js`).
 * Mounted once in the root layout so login, workspace and per-note pages are
 * all installable as PWAs.
 */
export function ServiceWorkerRegister() {
  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;

    let cancelled = false;
    const register = () => {
      if (cancelled) return;
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch((error: unknown) => {
        console.warn(
          "[obsidian-web] Service worker registration failed:",
          error instanceof Error ? error.message : "unknown error",
        );
      });
    };

    if (document.readyState === "complete") register();
    else window.addEventListener("load", register, { once: true });

    return () => {
      cancelled = true;
      window.removeEventListener("load", register);
    };
  }, []);

  return null;
}
