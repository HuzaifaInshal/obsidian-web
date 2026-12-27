"use client";

import { useMemo } from "react";
import {
  AlertTriangle,
  Hash,
  Link2,
  ListTree,
  Loader2,
  RefreshCw,
  X,
} from "lucide-react";
import { useVault } from "@/components/workspace/VaultProvider";
import { HighlightedText } from "@/components/ui/HighlightedText";
import { extractOutline, extractTags } from "@/lib/markdown";
import { noteTitle } from "@/lib/paths";
import { isTabReadable } from "@/lib/tabs";
import { cn } from "@/lib/utils";
import type { BacklinkFile, OutlineItem, RightTab, Tab } from "@/types/vault";

interface RightSidebarProps {
  /** Called by the header close button. */
  onClose: () => void;
  className?: string;
}

function unavailableMessage(tab: Tab | null): string | null {
  if (!tab) return null;
  if (tab.loading) return "Loading note…";
  if (tab.error) return "This note could not be loaded.";
  if (tab.binary) return "Binary files have no outline or tags.";
  if (tab.kind === "encrypted" && !tab.unlocked) {
    return "Unlock this encrypted note to inspect its headings and tags.";
  }
  return null;
}

function NotePlaceholder({ message, icon }: { message: string; icon?: React.ReactNode }) {
  return (
    <div className="flex h-full flex-col items-center justify-center px-5 py-8 text-center">
      {icon && <div className="mb-2.5 text-[#555]">{icon}</div>}
      <p className="max-w-[220px] text-[12px] leading-relaxed text-[#7f7f7f]">{message}</p>
    </div>
  );
}

/* ------------------------------- Backlinks ------------------------------- */

function BacklinkCard({
  link,
  onOpen,
}: {
  link: BacklinkFile;
  onOpen: (path: string, line: number) => void;
}) {
  const first = link.matches[0];
  return (
    <div className="rounded-lg border border-[#2c2c2c] bg-[#1b1b1b] transition-colors hover:border-[#3b3452]">
      <button
        type="button"
        onClick={() => onOpen(link.path, first?.line ?? 1)}
        className="flex w-full items-start gap-2 px-3 py-2.5 text-left"
        title={`Open ${link.path}`}
      >
        <Link2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#a78bfa]" />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="truncate text-[12.5px] font-medium text-[#e2e2e2]">
              {link.title}
            </span>
            <span className="shrink-0 rounded-full border border-[#3a3158] bg-[#28223a] px-1.5 text-[10px] leading-[16px] text-[#c4b5fd]">
              {link.count}
            </span>
          </span>
          <span className="mt-0.5 block truncate text-[10.5px] text-[#777]">
            {link.path}
          </span>
        </span>
      </button>
      {link.matches.length > 0 && (
        <div className="border-t border-[#282828] px-2 py-1.5">
          {link.matches.map((match, index) => (
            <button
              key={`${match.line}-${index}`}
              type="button"
              onClick={() => onOpen(link.path, match.line)}
              className="flex w-full items-start gap-2 rounded-md px-1.5 py-1 text-left text-[11.5px] leading-relaxed text-[#9d9d9d] transition-colors hover:bg-[#262626] hover:text-[#d8d8d8]"
              title={`Open ${link.path} at line ${match.line}`}
            >
              <span className="mt-[2px] w-7 shrink-0 text-right font-mono text-[10px] text-[#666]">
                {match.line}
              </span>
              <span className="min-w-0 flex-1 break-words">
                <HighlightedText
                  text={match.preview}
                  start={match.matchStart}
                  length={match.matchLength}
                />
              </span>
            </button>
          ))}
          {link.count > link.matches.length && (
            <div className="px-1.5 pb-0.5 pt-1 text-[10.5px] text-[#6f6f6f]">
              +{link.count - link.matches.length} more mention
              {link.count - link.matches.length === 1 ? "" : "s"} in this note
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function BacklinksPanel() {
  const { activeTab, backlinks, refreshBacklinks, openFile } = useVault();

  if (!activeTab) {
    return (
      <NotePlaceholder
        icon={<Link2 className="h-5 w-5" />}
        message="Open a note to see which other notes link to it."
      />
    );
  }

  const title = noteTitle(activeTab.path);

  if (backlinks.loading && backlinks.items.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 py-10 text-[12px] text-[#888]">
        <Loader2 className="h-4 w-4 animate-spin text-[#a78bfa]" />
        Searching for backlinks…
      </div>
    );
  }

  if (backlinks.error) {
    return (
      <div className="p-3.5">
        <div className="ow-error" role="alert">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span className="min-w-0 flex-1 break-words">{backlinks.error}</span>
        </div>
        <button
          type="button"
          onClick={refreshBacklinks}
          className="ow-btn ow-btn-secondary mt-3 w-full"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Try again
        </button>
      </div>
    );
  }

  if (backlinks.items.length === 0) {
    return (
      <NotePlaceholder
        icon={<Link2 className="h-5 w-5" />}
        message={`No notes link to [[${title}]] yet. Links to this note from other Markdown files will appear here.`}
      />
    );
  }

  return (
    <div className="space-y-2 p-2.5">
      <div className="flex items-center justify-between gap-2 px-1 pb-0.5">
        <span className="min-w-0 truncate text-[10.5px] uppercase tracking-wider text-[#6f6f6f]">
          Linked from {backlinks.items.length} note
          {backlinks.items.length === 1 ? "" : "s"}
        </span>
        <button
          type="button"
          onClick={refreshBacklinks}
          className="ow-icon-btn h-6 w-6 shrink-0"
          title="Refresh backlinks"
          aria-label="Refresh backlinks"
        >
          {backlinks.loading ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : (
            <RefreshCw className="h-3 w-3" />
          )}
        </button>
      </div>
      {backlinks.items.map((link) => (
        <BacklinkCard
          key={link.path}
          link={link}
          onOpen={(path, line) => void openFile(path, { line })}
        />
      ))}
    </div>
  );
}

/* --------------------------------- Outline -------------------------------- */

function OutlinePanel({ outline }: { outline: OutlineItem[] }) {
  const { jumpToOutline } = useVault();

  if (outline.length === 0) {
    return (
      <NotePlaceholder
        icon={<ListTree className="h-5 w-5" />}
        message="No headings yet. Add Markdown headings like # Title or ## Section to build an outline."
      />
    );
  }

  return (
    <nav className="space-y-0.5 p-2" aria-label="Note outline">
      {outline.map((item) => (
        <button
          key={`${item.index}-${item.line}`}
          type="button"
          onClick={() => jumpToOutline(item)}
          className="group flex w-full items-baseline gap-2 rounded-md py-1.5 pr-2 text-left text-[12.5px] leading-snug text-[#a9a9a9] transition-colors hover:bg-[#262626] hover:text-[#ededed]"
          style={{ paddingLeft: `${8 + (Math.min(item.level, 6) - 1) * 12}px` }}
          title={`Jump to "${item.text}" (line ${item.line})`}
        >
          <span className="w-5 shrink-0 font-mono text-[9.5px] uppercase text-[#5f5f5f] group-hover:text-[#9a83e8]">
            h{item.level}
          </span>
          <span className={cn("min-w-0 flex-1 truncate", item.level === 1 && "font-medium text-[#d9d9d9] group-hover:text-white")}>
            {item.text}
          </span>
        </button>
      ))}
    </nav>
  );
}

/* ---------------------------------- Tags ---------------------------------- */

function TagsPanel({ tags }: { tags: Array<{ tag: string; count: number }> }) {
  const { jumpToTag } = useVault();

  if (tags.length === 0) {
    return (
      <NotePlaceholder
        icon={<Hash className="h-5 w-5" />}
        message="No tags in this note yet. Type #tag anywhere in your note to categorize it."
      />
    );
  }

  return (
    <div className="p-3">
      <div className="mb-2.5 text-[10.5px] uppercase tracking-wider text-[#6f6f6f]">
        {tags.length} tag{tags.length === 1 ? "" : "s"} in this note
      </div>
      <div className="flex flex-wrap gap-1.5">
        {tags.map(({ tag, count }) => (
          <button
            key={tag}
            type="button"
            onClick={() => jumpToTag(tag)}
            className="group flex max-w-full items-center gap-1 rounded-full border border-[#342d4f] bg-[#221d31] px-2.5 py-1 text-[11.5px] text-[#bfb3e8] transition-colors hover:border-[#55458a] hover:bg-[#2c2444] hover:text-[#e6deff]"
            title={`Jump to #${tag}`}
          >
            <span className="truncate">#{tag}</span>
            <span className="shrink-0 rounded-full bg-[#342b52] px-1.5 text-[10px] leading-[16px] text-[#9c8bd8] group-hover:bg-[#44386b] group-hover:text-[#d5c9ff]">
              {count}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------- RightSidebar ------------------------------ */

const RIGHT_TABS: Array<{
  id: RightTab;
  label: string;
  icon: React.ReactNode;
}> = [
  { id: "backlinks", label: "Backlinks", icon: <Link2 className="h-3.5 w-3.5" /> },
  { id: "outline", label: "Outline", icon: <ListTree className="h-3.5 w-3.5" /> },
  { id: "tags", label: "Tags", icon: <Hash className="h-3.5 w-3.5" /> },
];

/**
 * Resizable right sidebar with Backlinks, Outline and Tags derived from the
 * active note. In mobile mode it is rendered inside an overlay drawer.
 */
export function RightSidebar({ onClose, className }: RightSidebarProps) {
  const { activeTab, rightTab, setRightTab, backlinks, jumpToOutline, jumpToTag } = useVault();

  const readable = Boolean(activeTab && isTabReadable(activeTab));
  const outline = useMemo(
    () => (readable && activeTab ? extractOutline(activeTab.content) : []),
    [readable, activeTab],
  );
  const tags = useMemo(
    () => (readable && activeTab ? extractTags(activeTab.content) : []),
    [readable, activeTab],
  );
  const blocked = unavailableMessage(activeTab);
  const activeTitle = activeTab ? noteTitle(activeTab.path) : "";

  // Keep the memoized callbacks referenced as values for clarity.
  void jumpToOutline;
  void jumpToTag;

  return (
    <aside
      className={cn(
        "flex h-full min-h-0 flex-col border-l border-[#262626] bg-[#1e1e1e]",
        className,
      )}
      aria-label="Note insights"
    >
      <div className="flex h-[38px] shrink-0 items-center gap-1 border-b border-[#262626] px-2">
        <div className="flex min-w-0 flex-1 items-center gap-0.5" role="tablist" aria-label="Right sidebar">
          {RIGHT_TABS.map((tab) => {
            const active = rightTab === tab.id;
            const count =
              tab.id === "backlinks"
                ? activeTab
                  ? backlinks.items.length
                  : 0
                : tab.id === "outline"
                  ? outline.length
                  : tags.length;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setRightTab(tab.id)}
                className={cn(
                  "flex h-7 items-center gap-1.5 rounded-md px-2 text-[11.5px] font-medium transition-colors",
                  active
                    ? "bg-[#2c2540] text-[#d7ccff]"
                    : "text-[#8f8f8f] hover:bg-[#282828] hover:text-[#d6d6d6]",
                )}
                title={tab.label}
              >
                {tab.icon}
                <span className="hidden xl:inline">{tab.label}</span>
                <span className="text-[10px] opacity-70">{count}</span>
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="ow-icon-btn h-6 w-6 shrink-0"
          title="Close right sidebar"
          aria-label="Close right sidebar"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {activeTab && (
        <div
          className="flex shrink-0 items-center gap-1.5 border-b border-[#262626] bg-[#1b1b1b] px-3 py-1.5 text-[11px] text-[#8b8b8b]"
          title={activeTab.path}
        >
          <span className="min-w-0 truncate">
            {rightTab === "backlinks"
              ? `Backlinks to ${activeTitle}`
              : rightTab === "outline"
                ? activeTitle
                : `Tags in ${activeTitle}`}
          </span>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto">
        {rightTab === "backlinks" && <BacklinksPanel />}

        {rightTab === "outline" &&
          (blocked ? (
            <NotePlaceholder icon={<ListTree className="h-5 w-5" />} message={blocked} />
          ) : (
            <OutlinePanel outline={outline} />
          ))}

        {rightTab === "tags" &&
          (blocked ? (
            <NotePlaceholder icon={<Hash className="h-5 w-5" />} message={blocked} />
          ) : (
            <TagsPanel tags={tags} />
          ))}
      </div>
    </aside>
  );
}
