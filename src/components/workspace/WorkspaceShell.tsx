"use client";

import {
  useCallback,
  useEffect,
  useRef,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import {
  VaultProvider,
  useVault,
} from "@/components/workspace/VaultProvider";
import { Ribbon } from "@/components/workspace/Ribbon";
import { LeftSidebar } from "@/components/workspace/LeftSidebar";
import { RightSidebar } from "@/components/workspace/RightSidebar";
import { TabBar } from "@/components/workspace/TabBar";
import { NoteHeader } from "@/components/workspace/NoteHeader";
import { TabBody } from "@/components/workspace/TabBody";
import { EmptyState } from "@/components/workspace/EmptyState";
import { StatusBar } from "@/components/workspace/StatusBar";
import { Toasts } from "@/components/workspace/Toasts";
import { TopProgressBar } from "@/components/ui/TopProgressBar";
import { ModalHost } from "@/components/modals/ModalHost";
import { ConfirmDialog } from "@/components/modals/ConfirmDialog";
import { clamp } from "@/lib/utils";
import type { ShellUser } from "@/types/vault";

const LEFT_MIN = 196;
const LEFT_MAX = 460;
const RIGHT_MIN = 214;
const RIGHT_MAX = 440;

function ResizeHandle({
  side,
  onPointerDown,
}: {
  side: "left" | "right";
  onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => void;
}) {
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={side === "left" ? "Resize left sidebar" : "Resize right sidebar"}
      onPointerDown={onPointerDown}
      className={[
        "group absolute top-0 z-30 h-full w-[7px] cursor-col-resize touch-none",
        side === "left" ? "-right-[3px]" : "-left-[3px]",
      ].join(" ")}
      title="Drag to resize"
    >
      <span className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-transparent transition-colors group-hover:bg-[#8b5cf6] group-active:bg-[#a78bfa]" />
    </div>
  );
}

function Workspace({ children }: { children?: ReactNode }) {
  const {
    isMobile,
    leftOpen,
    rightOpen,
    leftWidth,
    rightWidth,
    setLeftWidth,
    setRightWidth,
    toggleRightSidebar,
    mobileDrawer,
    closeMobileDrawer,
    tabs,
    activeTab,
    activeTabId,
    modal,
    confirmOptions,
    syncVault,
    treeLoading,
    treeRefreshing,
  } = useVault();

  const progressActive =
    treeLoading ||
    treeRefreshing ||
    tabs.some((tab) => tab.loading || tab.saving);

  const dragCleanupRef = useRef<(() => void) | null>(null);

  // Clean up any in-progress drag on unmount.
  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
    };
  }, []);

  // Escape closes a mobile drawer when no dialog is layered above it.
  useEffect(() => {
    if (!mobileDrawer) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || modal || confirmOptions) return;
      closeMobileDrawer();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileDrawer, modal, confirmOptions, closeMobileDrawer]);

  const beginResize = useCallback(
    (side: "left" | "right") => (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.button !== 0 && event.pointerType === "mouse") return;
      event.preventDefault();
      dragCleanupRef.current?.();

      const startX = event.clientX;
      const startWidth = side === "left" ? leftWidth : rightWidth;
      const min = side === "left" ? LEFT_MIN : RIGHT_MIN;
      const max = side === "left" ? LEFT_MAX : RIGHT_MAX;

      const previousCursor = document.body.style.cursor;
      const previousSelect = document.body.style.userSelect;
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";

      const handleMove = (moveEvent: PointerEvent) => {
        const delta = moveEvent.clientX - startX;
        const raw = side === "left" ? startWidth + delta : startWidth - delta;
        const next = clamp(Math.round(raw), min, max);
        if (side === "left") setLeftWidth(next);
        else setRightWidth(next);
      };

      const cleanup = () => {
        window.removeEventListener("pointermove", handleMove);
        window.removeEventListener("pointerup", cleanup);
        window.removeEventListener("pointercancel", cleanup);
        document.body.style.cursor = previousCursor;
        document.body.style.userSelect = previousSelect;
        dragCleanupRef.current = null;
      };

      dragCleanupRef.current = cleanup;
      window.addEventListener("pointermove", handleMove);
      window.addEventListener("pointerup", cleanup);
      window.addEventListener("pointercancel", cleanup);
    },
    [leftWidth, rightWidth, setLeftWidth, setRightWidth],
  );

  // `syncVault` is referenced by the ribbon indirectly; keep it out of unused warnings.
  void syncVault;

  return (
    <div className="ow-workspace flex h-dvh w-full overflow-hidden bg-[#1e1e1e] text-[#dadada]">
      <TopProgressBar active={progressActive} />
      <Ribbon />

      {/* Desktop: left sidebar */}
      {!isMobile && leftOpen && (
        <div
          className="relative h-full shrink-0"
          style={{ width: leftWidth }}
          data-sidebar="left"
        >
          <LeftSidebar className="w-full" />
          <ResizeHandle side="left" onPointerDown={beginResize("left")} />
        </div>
      )}

      {/* Center workspace */}
      <main className="flex h-full min-w-0 flex-1 flex-col overflow-hidden bg-[#181818]">
        <TabBar />
        <NoteHeader />
        <div className="relative min-h-0 flex-1 overflow-hidden">
          {!activeTab ? (
            <EmptyState />
          ) : (
            tabs.map((tab) => (
              <TabBody key={tab.id} tab={tab} active={tab.id === activeTabId} />
            ))
          )}
        </div>
        <StatusBar />
      </main>

      {/* Desktop: right sidebar */}
      {!isMobile && rightOpen && (
        <div
          className="relative h-full shrink-0"
          style={{ width: rightWidth }}
          data-sidebar="right"
        >
          <RightSidebar onClose={toggleRightSidebar} className="w-full" />
          <ResizeHandle side="right" onPointerDown={beginResize("right")} />
        </div>
      )}

      {/* Mobile overlay drawers */}
      {isMobile && mobileDrawer === "left" && (
        <div className="fixed inset-0 z-[60] flex">
          <button
            type="button"
            className="absolute inset-0 cursor-default bg-black/55 backdrop-blur-[1px]"
            onClick={closeMobileDrawer}
            aria-label="Close left sidebar"
            tabIndex={-1}
          />
          <div className="ow-drawer-left relative z-10 h-full w-[min(88vw,340px)] shadow-2xl shadow-black/70">
            <LeftSidebar onClose={closeMobileDrawer} className="w-full" />
          </div>
        </div>
      )}

      {isMobile && mobileDrawer === "right" && (
        <div className="fixed inset-0 z-[60] flex justify-end">
          <button
            type="button"
            className="absolute inset-0 cursor-default bg-black/55 backdrop-blur-[1px]"
            onClick={closeMobileDrawer}
            aria-label="Close right sidebar"
            tabIndex={-1}
          />
          <div className="ow-drawer-right relative z-10 h-full w-[min(90vw,360px)] shadow-2xl shadow-black/70">
            <RightSidebar onClose={closeMobileDrawer} className="w-full" />
          </div>
        </div>
      )}

      <ModalHost />
      <ConfirmDialog />
      <Toasts />
      {children}
    </div>
  );
}

/** Client entry for the authenticated workspace (shared by all vault routes). */
export function WorkspaceShell({
  user,
  children,
}: {
  user: ShellUser;
  children?: ReactNode;
}) {
  return (
    <VaultProvider user={user}>
      <Workspace>{children}</Workspace>
    </VaultProvider>
  );
}
