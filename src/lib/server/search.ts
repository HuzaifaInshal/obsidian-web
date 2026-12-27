import type { Octokit } from "@octokit/rest";
import {
  MAX_GRAPH_FILES,
  MAX_SEARCH_FILES,
  MAX_SEARCH_FILE_BYTES,
  MAX_SEARCH_MATCHES_PER_FILE,
} from "@/lib/constants";
import {
  getBaseName,
  isEncryptedPath,
  isMarkdownPath,
  isTextLikePath,
  noteTitle,
  parseWikilinkInner,
  resolveWikilinkTarget,
} from "@/lib/paths";
import { fetchBlobText, mapWithConcurrency } from "@/lib/server/github";
import { HttpError } from "@/lib/server/http";
import type {
  BacklinkFile,
  BacklinkMatch,
  BacklinksResponse,
  GraphLink,
  GraphNode,
  GraphResponse,
  SearchResponse,
  SearchResultItem,
  TreeEntry,
} from "@/types/vault";

const SCAN_CONCURRENCY = 6;
const MAX_PREVIEW_LENGTH = 200;

/* -------------------------------------------------------------------------- */
/*                               Text utilities                               */
/* -------------------------------------------------------------------------- */

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Find fenced code block ranges (``` or ~~~), including unclosed fences to the
 * end of the document. Line offsets are preserved when blanking them out.
 */
function findFencedCodeRanges(text: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  const lines = text.split("\n");
  let offset = 0;
  let open: { char: string; length: number; start: number } | null = null;

  for (const line of lines) {
    if (!open) {
      const opening = /^ {0,3}(`{3,}|~{3,})/.exec(line);
      const fence = opening?.[1];
      if (fence) {
        open = { char: fence.charAt(0), length: fence.length, start: offset };
      }
    } else {
      const closingPattern = new RegExp(
        `^ {0,3}${escapeRegExp(open.char)}{${open.length},}[ \\t]*$`,
      );
      if (closingPattern.test(line)) {
        ranges.push([open.start, offset + line.length]);
        open = null;
      }
    }
    offset += line.length + 1;
  }

  if (open) {
    ranges.push([open.start, text.length]);
  }
  return ranges;
}

/**
 * Replace fenced code blocks (and optionally inline code spans) with spaces
 * while preserving newlines and the original string length, so match offsets
 * still map to the right line/column in the original note.
 */
export function stripCodeForAnalysis(
  content: string,
  options: { inline?: boolean } = {},
): string {
  let result = "";
  let cursor = 0;
  for (const [start, end] of findFencedCodeRanges(content)) {
    if (start < cursor) continue;
    result += content.slice(cursor, start);
    result += content.slice(start, end).replace(/[^\n]/g, " ");
    cursor = end;
  }
  result += content.slice(cursor);

  if (options.inline) {
    result = result.replace(/(`+)([^`\n]*?)\1/g, (match) => " ".repeat(match.length));
  }
  return result;
}

function lineNumberAt(text: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i += 1) {
    if (text.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

function buildSnippet(
  lineText: string,
  matchColumn: number,
  matchLength: number,
): { preview: string; matchStart: number; matchLength: number } {
  const raw = lineText.replace(/\r$/, "");
  const before = raw.slice(0, matchColumn).replace(/\t/g, "  ");
  const after = raw.slice(matchColumn + matchLength).replace(/\t/g, "  ");
  const matchText = raw.slice(matchColumn, matchColumn + matchLength).replace(/\t/g, "  ");
  const truncatedBefore =
    before.length > 48 ? `…${before.slice(before.length - 48)}` : before;
  const truncatedAfter = after.length > 120 ? `${after.slice(0, 120)}…` : after;
  const preview = `${truncatedBefore}${matchText}${truncatedAfter}`.trimEnd();
  return {
    preview: preview.slice(0, MAX_PREVIEW_LENGTH),
    matchStart: truncatedBefore.length,
    matchLength: Math.min(matchText.length, Math.max(0, MAX_PREVIEW_LENGTH - truncatedBefore.length)),
  };
}

/* -------------------------------------------------------------------------- */
/*                                Candidates                                  */
/* -------------------------------------------------------------------------- */

function blobEntries(entries: readonly TreeEntry[]): TreeEntry[] {
  return entries.filter((entry) => entry.type === "blob");
}

function countEncrypted(entries: readonly TreeEntry[]): number {
  return blobEntries(entries).filter((entry) => isEncryptedPath(entry.path)).length;
}

/**
 * Text blobs eligible for content scanning, markdown first so note content is
 * never starved by large code/asset trees. Encrypted notes are never scanned.
 */
function scanCandidates(entries: readonly TreeEntry[], maxFiles: number): {
  candidates: TreeEntry[];
  truncated: boolean;
} {
  const eligible = blobEntries(entries)
    .filter((entry) => {
      if (isEncryptedPath(entry.path)) return false;
      if (!isTextLikePath(entry.path)) return false;
      if (entry.size !== undefined && entry.size > MAX_SEARCH_FILE_BYTES) return false;
      return true;
    })
    .sort((a, b) => {
      const aMd = isMarkdownPath(a.path) ? 0 : 1;
      const bMd = isMarkdownPath(b.path) ? 0 : 1;
      return aMd - bMd || a.path.localeCompare(b.path);
    });
  return {
    candidates: eligible.slice(0, maxFiles),
    truncated: eligible.length > maxFiles,
  };
}

/* -------------------------------------------------------------------------- */
/*                              Vault text search                             */
/* -------------------------------------------------------------------------- */

export async function searchVault(
  octokit: Octokit,
  entries: readonly TreeEntry[],
  options: { query: string; includeContent: boolean; limit: number; treeTruncated: boolean },
): Promise<SearchResponse> {
  const query = options.query.trim();
  if (!query) {
    throw new HttpError(400, "Missing search query ('q').");
  }
  const needle = query.toLowerCase();
  const limit = Math.min(Math.max(1, Math.floor(options.limit) || 60), 200);
  const results: SearchResultItem[] = [];
  let truncated = options.treeTruncated;
  let scanned = 0;

  // 1. Filename / path matches, ranked by how well the name matches.
  const fileMatches = blobEntries(entries)
    .map((entry) => {
      const name = getBaseName(entry.path).toLowerCase();
      const path = entry.path.toLowerCase();
      let rank = -1;
      if (name === needle) rank = 0;
      else if (name.startsWith(needle)) rank = 1;
      else if (name.includes(needle)) rank = 2;
      else if (path.startsWith(needle)) rank = 3;
      else if (path.includes(needle)) rank = 4;
      return { entry, rank, name };
    })
    .filter((item) => item.rank >= 0)
    .sort((a, b) => a.rank - b.rank || a.name.length - b.name.length || a.entry.path.localeCompare(b.entry.path));

  for (const match of fileMatches) {
    if (results.length >= limit) {
      truncated = true;
      break;
    }
    results.push({
      path: match.entry.path,
      name: getBaseName(match.entry.path),
      kind: "filename",
    });
  }

  const encryptedSkipped = countEncrypted(entries);

  // 2. Content matches (optional; may use many GitHub API calls on the first run).
  if (options.includeContent && results.length < limit) {
    const { candidates, truncated: candidatesTruncated } = scanCandidates(entries, MAX_SEARCH_FILES);
    if (candidatesTruncated) truncated = true;
    scanned = candidates.length;
    if (scanned === 0) {
      return { query, results, total: results.length, truncated, scanned, encryptedSkipped };
    }

    const texts = await mapWithConcurrency(candidates, SCAN_CONCURRENCY, (entry) =>
      fetchBlobText(octokit, entry.sha),
    );

    let hitLimit = false;
    for (let fileIndex = 0; fileIndex < candidates.length && !hitLimit; fileIndex += 1) {
      const entry = candidates[fileIndex] as TreeEntry;
      const content = texts[fileIndex];
      if (content === undefined || content === null) continue;
      const lines = content.split(/\r?\n/);
      let matchesForFile = 0;

      for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
        const line = lines[lineIndex] ?? "";
        const lowerLine = line.toLowerCase();
        const column = lowerLine.indexOf(needle);
        if (column === -1) continue;
        if (results.length >= limit) {
          truncated = true;
          hitLimit = true;
          break;
        }
        const snippet = buildSnippet(line, column, query.length);
        results.push({
          path: entry.path,
          name: getBaseName(entry.path),
          kind: "content",
          line: lineIndex + 1,
          preview: snippet.preview,
          matchStart: snippet.matchStart,
          matchLength: snippet.matchLength,
        });
        matchesForFile += 1;
        if (matchesForFile >= MAX_SEARCH_MATCHES_PER_FILE) {
          // There may be more occurrences in this file; note truncation if we
          // hit the cap and more lines exist below.
          if (lineIndex < lines.length - 1) {
            for (let rest = lineIndex + 1; rest < lines.length; rest += 1) {
              if ((lines[rest] ?? "").toLowerCase().includes(needle)) {
                truncated = true;
                break;
              }
            }
          }
          break;
        }
      }
    }
  }

  return {
    query,
    results,
    total: results.length,
    truncated,
    scanned,
    encryptedSkipped,
  };
}

/* -------------------------------------------------------------------------- */
/*                                 Backlinks                                  */
/* -------------------------------------------------------------------------- */

export async function findBacklinks(
  octokit: Octokit,
  entries: readonly TreeEntry[],
  options: { title: string; treeTruncated: boolean },
): Promise<BacklinksResponse> {
  const title = options.title.trim().replace(/^#+/, "").replace(/\.(md|mdenc)$/i, "").trim();
  if (!title) {
    throw new HttpError(400, "Missing backlink target ('backlink').");
  }
  const escaped = escapeRegExp(title);
  const pattern = new RegExp(
    `\\[\\[\\s*(?:[^\\]\\|#\\n]*\\/)?${escaped}\\s*(?:\\.(?:md|mdenc))?\\s*(?:#[^\\]\\|\\n]*)?\\s*(?:\\|[^\\]\\n]*)?\\]\\]`,
    "gi",
  );

  const { candidates, truncated: candidatesTruncated } = scanCandidates(entries, MAX_SEARCH_FILES);
  const truncated = options.treeTruncated || candidatesTruncated;
  const encryptedSkipped = countEncrypted(entries);

  if (candidates.length === 0) {
    return { query: title, backlinks: [], scanned: 0, truncated, encryptedSkipped };
  }

  const texts = await mapWithConcurrency(candidates, SCAN_CONCURRENCY, (entry) =>
    fetchBlobText(octokit, entry.sha),
  );

  const backlinks: BacklinkFile[] = [];

  for (let index = 0; index < candidates.length; index += 1) {
    const entry = candidates[index] as TreeEntry;
    const content = texts[index];
    if (content === undefined || content === null) continue;

    // Ignore wikilinks inside code blocks / inline code.
    const stripped = stripCodeForAnalysis(content, { inline: true });
    const lines = content.split(/\r?\n/);
    const strippedLines = stripped.split(/\r?\n/);
    const matches: BacklinkMatch[] = [];
    let count = 0;

    pattern.lastIndex = 0;
    for (let match = pattern.exec(stripped); match !== null; match = pattern.exec(stripped)) {
      count += 1;
      if (matches.length < 4) {
        const line = lineNumberAt(stripped, match.index);
        const lineStart = stripped.lastIndexOf("\n", match.index - 1) + 1;
        const rawLine = lines[line - 1] ?? "";
        const strippedLine = strippedLines[line - 1] ?? rawLine;
        // Column in the original line: strippedLine has the same length as rawLine.
        const column = match.index - lineStart;
        const safeColumn = Math.min(column, rawLine.length);
        const matchedLength = Math.min(match[0].length, Math.max(0, strippedLine.length - column));
        const snippet = buildSnippet(rawLine, safeColumn, Math.max(1, matchedLength));
        matches.push({ line, ...snippet });
      }
    }

    if (count > 0) {
      backlinks.push({
        path: entry.path,
        name: getBaseName(entry.path),
        title: noteTitle(entry.path),
        count,
        matches,
      });
    }
  }

  return {
    query: title,
    backlinks,
    scanned: candidates.length,
    truncated,
    encryptedSkipped,
  };
}

/* -------------------------------------------------------------------------- */
/*                                 Graph view                                 */
/* -------------------------------------------------------------------------- */

export async function buildVaultGraph(
  octokit: Octokit,
  entries: readonly TreeEntry[],
  options: { treeTruncated: boolean },
): Promise<GraphResponse> {
  const encryptedSkipped = countEncrypted(entries);
  const eligible = blobEntries(entries)
    .filter((entry) => {
      if (!isMarkdownPath(entry.path)) return false;
      if (entry.size !== undefined && entry.size > MAX_SEARCH_FILE_BYTES) return false;
      return true;
    })
    .sort((a, b) => a.path.localeCompare(b.path));

  let truncated = options.treeTruncated || eligible.length > MAX_GRAPH_FILES;
  const candidates = eligible.slice(0, MAX_GRAPH_FILES);
  if (candidates.length === 0) {
    return { nodes: [], links: [], scanned: 0, truncated, encryptedSkipped };
  }

  const texts = await mapWithConcurrency(candidates, SCAN_CONCURRENCY, (entry) =>
    fetchBlobText(octokit, entry.sha),
  );

  const docs: Array<{ path: string; title: string; content: string }> = [];
  for (let index = 0; index < candidates.length; index += 1) {
    const entry = candidates[index] as TreeEntry;
    const content = texts[index];
    if (content === undefined || content === null) continue;
    docs.push({ path: entry.path, title: noteTitle(entry.path), content });
  }

  const nodes: GraphNode[] = docs.map((doc) => ({ id: doc.path, title: doc.title }));
  const files = nodes.map((node) => ({ path: node.id }));
  const nodeIds = new Set(nodes.map((node) => node.id));
  const links: GraphLink[] = [];
  const seen = new Set<string>();
  const linkPattern = /\[\[([^[\]\n]{1,300})\]\]/g;
  const MAX_LINKS = 4000;

  outer: for (const doc of docs) {
    const stripped = stripCodeForAnalysis(doc.content, { inline: true });
    linkPattern.lastIndex = 0;
    for (let match = linkPattern.exec(stripped); match !== null; match = linkPattern.exec(stripped)) {
      const inner = match[1];
      if (!inner) continue;
      const parsed = parseWikilinkInner(inner);
      if (!parsed.target) continue; // same-note heading link
      const resolved = resolveWikilinkTarget(parsed.target, doc.path, files);
      if (!resolved || resolved === doc.path || !nodeIds.has(resolved)) continue;
      const key = `${doc.path}\u0000${resolved}`;
      if (seen.has(key)) continue;
      seen.add(key);
      links.push({ source: doc.path, target: resolved });
      if (links.length >= MAX_LINKS) {
        truncated = true;
        break outer;
      }
    }
  }

  return {
    nodes,
    links,
    scanned: docs.length,
    truncated,
    encryptedSkipped,
  };
}
