"use client";

import { useEffect, useState } from "react";

/**
 * Slim BProgress/NProgress-style bar pinned to the top of the workspace.
 * Shown while the vault tree loads, a note is fetched, or a commit is saving;
 * trickles forward while active and snaps to 100% before fading out.
 */
export function TopProgressBar({ active }: { active: boolean }) {
  const [progress, setProgress] = useState(0);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const timers: number[] = [];

    if (active) {
      const start = window.setTimeout(() => {
        if (cancelled) return;
        setVisible(true);
        setProgress((previous) => (previous > 0 && previous < 90 ? previous : 8));
      }, 0);
      timers.push(start);

      const interval = window.setInterval(() => {
        if (cancelled) return;
        setProgress((previous) => {
          if (previous >= 92) return previous;
          return previous + Math.max(0.5, (92 - previous) * 0.09);
        });
      }, 180);
      timers.push(interval);

      return () => {
        cancelled = true;
        window.clearTimeout(start);
        window.clearInterval(interval);
      };
    }

    // Finish whatever is visible, then fade/reset.
    const finish = window.setTimeout(() => {
      if (cancelled) return;
      setProgress((previous) => (previous > 0 ? 100 : previous));
    }, 0);
    const hide = window.setTimeout(() => {
      if (cancelled) return;
      setVisible(false);
      setProgress(0);
    }, 460);
    timers.push(finish, hide);

    return () => {
      cancelled = true;
      for (const timer of timers) window.clearTimeout(timer);
    };
  }, [active]);

  return (
    <div
      aria-hidden="true"
      data-ow-progress-bar
      data-visible={visible ? "true" : "false"}
      data-progress={Math.round(progress)}
      className="pointer-events-none fixed inset-x-0 top-0 z-[130] h-[3px] transition-opacity duration-300 ease-out"
      style={{
        top: "env(safe-area-inset-top, 0px)",
        opacity: visible ? 1 : 0,
      }}
    >
      <div
        className="h-full rounded-r-full bg-gradient-to-r from-[#7c3aed] via-[#8b5cf6] to-[#d8ccff] shadow-[0_0_10px_rgba(139,92,246,0.9),0_0_4px_rgba(196,181,253,0.8)] transition-[width] duration-200 ease-out"
        style={{ width: `${progress}%` }}
      />
    </div>
  );
}
