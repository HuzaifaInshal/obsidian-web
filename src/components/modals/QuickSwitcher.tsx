"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  File,
  FileSearch,
  FileText,
  LockKeyhole,
  Search,
} from "lucide-react";
import { useVault } from "@/components/workspace/VaultProvider";
import { fuzzyMatch } from "@/lib/fuzzy";
import { displayFileName, isEncryptedPath } from "@/lib/paths";
import { cn } from "@/lib/utils";
import type { FileNode } from "@/types/vault";
import { Modal } from "./Modal";

interface ScoredFile {
  file: FileNode;
  score: number;
  nameIndices: number[];
  pathIndices: number[];
}

const MAX_RESULTS = 60;

function rankFiles(files: FileNode[], query: string): ScoredFile[] {
  const trimmed = query.trim();
  if (!trimmed) {
    return files.slice(0, MAX_RESULTS).map((file) => ({
      file,
      score: 0,
      nameIndices: [],
      pathIndices: [],
    }));
  }

  const queryLower = trimmed.toLowerCase();
  const scored: ScoredFile[] = [];
  for (const file of files) {
    const name = displayFileName(file.path);
    const nameMatch = fuzzyMatch(queryLower, name);
    const pathMatch = fuzzyMatch(queryLower, file.path);
    if (!nameMatch && !pathMatch) continue;

    const nameScore = nameMatch ? nameMatch.score + 28 : -Infinity;
    const pathScore = pathMatch ? pathMatch.score : -Infinity;
    const useName = nameScore >= pathScore;
    const score = Math.max(nameScore, pathScore);
    scored.push({
      file,
      score,
      nameIndices: useName && nameMatch ? nameMatch.indices : [],
      pathIndices: pathMatch ? pathMatch.indices : [],
    });
  }

  scored.sort(
    (a, b) =>
      b.score - a.score ||
      a.file.path.length - b.file.path.length ||
      a.file.path.localeCompare(b.file.path),
  );
  return scored.slice(0, MAX_RESULTS);
}

/** Render text with fuzzy-matched characters highlighted. */
function FuzzyText({
  text,
  indices,
  className,
}: {
  text: string;
  indices: number[];
  className?: string;
}) {
  const set = new Set(indices);
  const characters = Array.from(text);
  if (set.size === 0) return <span className={className}>{text}</span>;
  return (
    <span className={className}>
      {characters.map((character, index) => (
        <span key={index}>
          {set.has(index) ? (
            <mark className="rounded-[2px] bg-transparent p-0 font-semibold text-[#d8c8ff]">
              {character}
            </mark>
          ) : (
            character
          )}
        </span>
      ))}
    </span>
  );
}

/** Ctrl/⌘+O fuzzy note switcher. */
export function QuickSwitcher() {
  const { closeModal, files, openFile, openModal } = useVault();
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const listRef = useRef<HTMLDivElement | null>(null);

  const results = useMemo(() => rankFiles(files, query), [files, query]);
  // Clamp during render so the selection stays valid if the file list shrinks.
  const safeIndex =
    results.length === 0 ? 0 : Math.min(selectedIndex, results.length - 1);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const selected = list.querySelector<HTMLElement>(`[data-index="${safeIndex}"]`);
    selected?.scrollIntoView({ block: "nearest" });
  }, [safeIndex, results]);

  const choose = (file: FileNode) => {
    closeModal();
    void openFile(file.path);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (results.length > 0) {
        setSelectedIndex((safeIndex + 1) % results.length);
      }
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (results.length > 0) {
        setSelectedIndex((safeIndex - 1 + results.length) % results.length);
      }
    } else if (event.key === "Enter") {
      event.preventDefault();
      const chosen = results[safeIndex];
      if (chosen) choose(chosen.file);
    }
  };

  return (
    <Modal
      title="Quick switcher"
      description="Jump to any note by name or path."
      icon={<FileSearch className="h-4 w-4" />}
      onClose={closeModal}
      size="lg"
      bodyClassName="px-4 pb-3 pt-3"
    >
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8b7bb5]" />
        <input
          type="text"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setSelectedIndex(0);
          }}
          onKeyDown={handleKeyDown}
          placeholder="Type a note name…"
          aria-label="Search notes to open"
          className="h-10 w-full rounded-lg border border-[#3a3352] bg-[#171717] pl-9 pr-3 text-[13.5px] text-[#ededed] outline-none transition-colors placeholder:text-[#666] focus:border-[#7c3aed] focus:ring-2 focus:ring-[#7c3aed]/25"
          autoFocus
          spellCheck={false}
          autoComplete="off"
        />
      </div>

      <div
        ref={listRef}
        className="mt-3 max-h-[min(52vh,420px)] min-h-[120px] overflow-y-auto rounded-lg border border-[#2c2c2c] bg-[#171717] p-1.5"
        role="listbox"
        aria-label="Matching notes"
      >
        {results.length === 0 && (
          <div className="flex flex-col items-center justify-center px-4 py-10 text-center">
            {files.length === 0 ? (
              <>
                <FileSearch className="h-5 w-5 text-[#5e5e5e]" />
                <p className="mt-2.5 text-[12.5px] text-[#b5b5b5]">
                  Your vault has no notes yet.
                </p>
                <button
                  type="button"
                  className="ow-btn ow-btn-primary ow-btn-sm mt-3"
                  onClick={() => {
                    closeModal();
                    openModal({ type: "new-note", encrypted: false });
                  }}
                >
                  Create a note
                </button>
              </>
            ) : (
              <>
                <Search className="h-5 w-5 text-[#5e5e5e]" />
                <p className="mt-2.5 text-[12.5px] text-[#b5b5b5]">
                  No notes match{" "}
                  <span className="font-medium text-[#d6c9ff]">&ldquo;{query.trim()}&rdquo;</span>
                </p>
                <p className="mt-1 text-[11.5px] text-[#777]">
                  Try fewer characters or a different path.
                </p>
              </>
            )}
          </div>
        )}

        {results.map(({ file, nameIndices, pathIndices }, index) => {
          const selected = index === safeIndex;
          const encrypted = isEncryptedPath(file.path);
          const markdown = /\.(md|markdown)$/i.test(file.path);
          return (
            <button
              key={file.path}
              type="button"
              role="option"
              aria-selected={selected}
              data-index={index}
              onMouseMove={() => {
                if (safeIndex !== index) setSelectedIndex(index);
              }}
              onClick={() => choose(file)}
              className={cn(
                "flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left transition-colors",
                selected ? "bg-[#2d2545]" : "hover:bg-[#232323]",
              )}
            >
              <span
                className={cn(
                  "flex h-7 w-7 shrink-0 items-center justify-center rounded-md",
                  selected
                    ? "bg-[#44356d] text-[#d8c8ff]"
                    : encrypted
                      ? "bg-[#2c2440] text-[#b29be8]"
                      : "bg-[#252525] text-[#9c9c9c]",
                )}
              >
                {encrypted ? (
                  <LockKeyhole className="h-3.5 w-3.5" />
                ) : markdown ? (
                  <FileText className="h-3.5 w-3.5" />
                ) : (
                  <File className="h-3.5 w-3.5" />
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span
                  className={cn(
                    "block truncate text-[13px] font-medium",
                    selected ? "text-[#f4f0ff]" : "text-[#dcdcdc]",
                  )}
                >
                  <FuzzyText
                    text={displayFileName(file.path)}
                    indices={nameIndices}
                  />
                </span>
                <span className="mt-0.5 block truncate font-mono text-[10.5px] text-[#7c7c7c]">
                  <FuzzyText text={file.path} indices={pathIndices} />
                </span>
              </span>
              {encrypted && (
                <span className="shrink-0 rounded border border-[#3d345e] bg-[#241e37] px-1.5 py-0.5 text-[9.5px] uppercase tracking-wider text-[#b8a4ff]">
                  encrypted
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 px-0.5 text-[10.5px] text-[#777]">
        <span className="flex items-center gap-3">
          <span className="flex items-center gap-1">
            <kbd className="ow-kbd">↑</kbd>
            <kbd className="ow-kbd">↓</kbd>
            navigate
          </span>
          <span className="flex items-center gap-1">
            <kbd className="ow-kbd">↵</kbd>
            open
          </span>
          <span className="flex items-center gap-1">
            <kbd className="ow-kbd">Esc</kbd>
            close
          </span>
        </span>
        <span className="tabular-nums">
          {results.length}
          {results.length === MAX_RESULTS && files.length > MAX_RESULTS ? "+" : ""} of{" "}
          {files.length} note{files.length === 1 ? "" : "s"}
        </span>
      </div>
    </Modal>
  );
}
