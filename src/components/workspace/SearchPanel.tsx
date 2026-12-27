"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  FileSearch,
  FileText,
  Loader2,
  Search,
  X,
} from "lucide-react";
import { useVault } from "@/components/workspace/VaultProvider";
import { HighlightedText } from "@/components/ui/HighlightedText";
import { apiFetch, errorMessage } from "@/lib/api-client";
import { displayFileName } from "@/lib/paths";
import { cn } from "@/lib/utils";
import type { SearchResponse, SearchResultItem } from "@/types/vault";

const SEARCH_LIMIT = 60;

/** Global vault search: filenames plus (optionally) note contents via /api/search. */
export function SearchPanel() {
  const {
    searchQuery,
    setSearchQuery,
    searchFocusNonce,
    openFile,
    vaultRevision,
  } = useVault();

  const [includeContent, setIncludeContent] = useState(true);
  // Each outcome is tagged with the request key it belongs to, so a new query
  // immediately reads as "loading" without resetting state inside an effect.
  const [outcome, setOutcome] = useState<{
    key: string;
    data: SearchResponse | null;
    error: string | null;
  } | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Focus the search input when opened from the ribbon/shortcut.
  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.focus();
    input.select();
  }, [searchFocusNonce]);

  const trimmedQuery = searchQuery.trim();
  const requestKey = trimmedQuery ? `${includeContent ? "1" : "0"}::${trimmedQuery}` : "";
  const current = requestKey && outcome?.key === requestKey ? outcome : null;
  const results = current?.data ?? null;
  const error = current?.error ?? null;
  const loading = Boolean(requestKey) && current === null;

  useEffect(() => {
    if (!requestKey) return;
    const controller = new AbortController();

    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams({
          q: trimmedQuery,
          limit: String(SEARCH_LIMIT),
        });
        if (includeContent) params.set("content", "1");
        const data = await apiFetch<SearchResponse>(`/api/search?${params.toString()}`, {
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        setOutcome({ key: requestKey, data, error: null });
      } catch (caught) {
        if (controller.signal.aborted) return;
        setOutcome({
          key: requestKey,
          data: null,
          error: errorMessage(caught, "Search failed. Please try again."),
        });
      }
    }, 260);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [requestKey, trimmedQuery, includeContent, vaultRevision]);

  const openResult = (item: SearchResultItem) => {
    if (item.line !== undefined) void openFile(item.path, { line: item.line });
    else void openFile(item.path);
  };

  const handleClear = () => {
    setSearchQuery("");
    setOutcome(null);
    inputRef.current?.focus();
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Search input */}
      <div className="shrink-0 space-y-2 px-2 pb-2 pt-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#7a7a7a]" />
          <input
            ref={inputRef}
            type="text"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                if (searchQuery) handleClear();
                else inputRef.current?.blur();
              }
            }}
            placeholder="Search notes…"
            aria-label="Search vault notes"
            className="h-8 w-full rounded-md border border-[#2d2d2d] bg-[#171717] pl-8 pr-12 text-[12px] text-[#dadada] outline-none transition-colors placeholder:text-[#666] focus:border-[#6d4bc7] focus:ring-1 focus:ring-[#7c3aed]/30"
            spellCheck={false}
            autoComplete="off"
            autoFocus
          />
          <div className="absolute right-1.5 top-1/2 flex -translate-y-1/2 items-center gap-0.5">
            {loading && <Loader2 className="h-3.5 w-3.5 animate-spin text-[#a78bfa]" />}
            {searchQuery && (
              <button
                type="button"
                onClick={handleClear}
                className="flex h-5 w-5 items-center justify-center rounded text-[#7a7a7a] hover:bg-[#2c2c2c] hover:text-[#e0e0e0]"
                aria-label="Clear search"
                title="Clear search"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 px-0.5">
          <label className="flex cursor-pointer select-none items-center gap-1.5 text-[11px] text-[#8f8f8f] hover:text-[#c5c5c5]">
            <input
              type="checkbox"
              checked={includeContent}
              onChange={(event) => setIncludeContent(event.target.checked)}
              className="h-3.5 w-3.5 cursor-pointer accent-[#7c3aed]"
            />
            Search note contents
          </label>
          {results && !loading && (
            <span className="text-[10.5px] tabular-nums text-[#6f6f6f]">
              {results.total} result{results.total === 1 ? "" : "s"}
            </span>
          )}
        </div>
      </div>

      {/* Results */}
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {!trimmedQuery && (
          <div className="px-3 py-8 text-center">
            <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl border border-[#2f2f2f] bg-[#1a1a1a]">
              <FileSearch className="h-4 w-4 text-[#8d7bc9]" />
            </div>
            <p className="mt-3 text-[12.5px] font-medium text-[#c9c9c9]">
              Search across your vault
            </p>
            <p className="mt-1.5 text-[11.5px] leading-relaxed text-[#7d7d7d]">
              Find notes by filename or by text inside them. Press{" "}
              <kbd className="ow-kbd">Ctrl/⌘ ⇧ F</kbd> from anywhere to jump here.
            </p>
          </div>
        )}

        {error && (
          <div className="p-1.5">
            <div className="ow-error" role="alert">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span className="min-w-0 flex-1 break-words">{error}</span>
            </div>
          </div>
        )}

        {trimmedQuery && !error && loading && !results && (
          <div className="flex flex-col items-center justify-center gap-2 py-10 text-[12px] text-[#888]">
            <Loader2 className="h-4 w-4 animate-spin text-[#a78bfa]" />
            Searching {includeContent ? "filenames and note contents" : "filenames"}…
          </div>
        )}

        {trimmedQuery && !error && !loading && results && results.results.length === 0 && (
          <div className="px-3 py-9 text-center">
            <Search className="mx-auto h-5 w-5 text-[#5d5d5d]" />
            <p className="mt-2.5 text-[12.5px] text-[#bdbdbd]">
              No matches for{" "}
              <span className="font-medium text-[#d9ceff]">&ldquo;{results.query}&rdquo;</span>
            </p>
            <p className="mt-1.5 text-[11.5px] leading-relaxed text-[#7d7d7d]">
              {includeContent
                ? "Try a shorter or differently spelled query."
                : "Turn on “Search note contents” to look inside notes as well."}
            </p>
          </div>
        )}

        {trimmedQuery && !error && results && results.results.length > 0 && (
          <>
            <div className="space-y-1">
              {results.results.map((item, index) => (
                <button
                  key={`${item.path}-${item.kind}-${item.line ?? 0}-${index}`}
                  type="button"
                  onClick={() => openResult(item)}
                  className="group block w-full rounded-lg border border-transparent px-2.5 py-2 text-left transition-colors hover:border-[#39325a] hover:bg-[#252130]"
                  title={
                    item.kind === "content"
                      ? `${item.path} · line ${item.line ?? 1}`
                      : item.path
                  }
                >
                  <div className="flex items-center gap-2">
                    {item.kind === "filename" ? (
                      <FileText className="h-3.5 w-3.5 shrink-0 text-[#a78bfa]" />
                    ) : (
                      <FileSearch className="h-3.5 w-3.5 shrink-0 text-[#7dd3fc]" />
                    )}
                    <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-[#e1e1e1]">
                      <HighlightedText
                        text={displayFileName(item.path)}
                        start={item.kind === "filename" ? item.matchStart : undefined}
                        length={item.kind === "filename" ? item.matchLength : undefined}
                      />
                    </span>
                    <span
                      className={cn(
                        "shrink-0 rounded px-1.5 text-[9.5px] uppercase tracking-wider",
                        item.kind === "filename"
                          ? "bg-[#2c2442] text-[#b8a4ff]"
                          : "bg-[#1c2c36] text-[#8fd4f5]",
                      )}
                    >
                      {item.kind === "filename" ? "name" : "text"}
                    </span>
                  </div>

                  <div className="mt-0.5 truncate pl-[22px] text-[10.5px] text-[#757575]">
                    {item.path}
                    {item.kind === "filename" && item.preview ? ` — ${item.preview}` : ""}
                  </div>

                  {item.kind === "content" && item.preview && (
                    <div className="mt-1.5 flex items-start gap-2 rounded-md bg-[#181818]/80 px-2 py-1.5 pl-[22px] text-[11.5px] leading-relaxed text-[#ababab] group-hover:bg-[#1d1a27]">
                      <span className="shrink-0 select-none font-mono text-[10px] text-[#666]">
                        {item.line ?? 1}
                      </span>
                      <HighlightedText
                        className="min-w-0 break-words"
                        text={item.preview}
                        start={item.matchStart}
                        length={item.matchLength}
                      />
                    </div>
                  )}
                </button>
              ))}
            </div>

            <div className="mt-3 space-y-1 px-2 text-[10.5px] leading-relaxed text-[#6f6f6f]">
              {results.total >= SEARCH_LIMIT && !results.truncated && (
                <p>
                  Showing the first {results.total} matches. Refine your query for
                  more specific results.
                </p>
              )}
              {results.truncated && (
                <p>
                  Results were capped for performance — refine your search to see
                  more.
                </p>
              )}
              {results.encryptedSkipped > 0 && (
                <p>
                  {results.encryptedSkipped} encrypted note
                  {results.encryptedSkipped === 1 ? " is" : "s are"} never searched by
                  content, keeping them zero-knowledge.
                </p>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
