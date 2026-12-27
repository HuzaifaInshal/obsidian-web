import type { FileNode, FolderNode, TreeEntry, TreeNode } from "@/types/vault";

const INVALID_SEGMENT_CHARS = /[<>:"|?*\u0000-\u001f\u007f]/;
const MAX_PATH_LENGTH = 500;
const RESERVED_SEGMENTS = new Set(["node_modules"]);

export function normalizeSlashes(value: string): string {
  return value.replace(/\\/g, "/").replace(/\/{2,}/g, "/");
}

export function getBaseName(path: string): string {
  const index = path.lastIndexOf("/");
  return index === -1 ? path : path.slice(index + 1);
}

export function getParentDir(path: string): string {
  const index = path.lastIndexOf("/");
  return index === -1 ? "" : path.slice(0, index);
}

export function joinPath(...parts: string[]): string {
  return parts
    .flatMap((part) => normalizeSlashes(part).split("/"))
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
    .join("/");
}

/** Strip a trailing `.md` only (used for display titles). */
export function stripMdExtension(name: string): string {
  return name.replace(/\.md$/i, "");
}

/** Basename without `.md` or `.mdenc` — used for `[[wikilinks]]` and backlinks. */
export function noteTitle(path: string): string {
  return getBaseName(path).replace(/\.(md|mdenc)$/i, "");
}

/** Label used in tabs and breadcrumbs: hides `.md`, keeps `.mdenc` visible. */
export function displayFileName(path: string): string {
  return stripMdExtension(getBaseName(path));
}

/**
 * Human-friendly note title used for the document title, share links and the
 * per-note PWA manifest (e.g. `auths.md` → `Auths`, `api_guide.md` → `Api Guide`).
 */
export function noteDisplayTitle(path: string): string {
  const raw = noteTitle(path).replace(/[_]+/g, " ").replace(/\s+/g, " ").trim();
  if (!raw) return "Untitled note";
  return raw.replace(/(^|\s)(\S)/g, (_match, lead: string, first: string) =>
    `${lead}${first.toLocaleUpperCase()}`,
  );
}

/** Shareable app URL for a note: `/note/folder/My%20Note.md`. */
export function noteRouteUrl(path: string): string {
  const clean = path.replace(/^\/+|\/+$/g, "");
  if (!clean) return "/";
  return `/note/${clean
    .split("/")
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join("/")}`;
}

export function isEncryptedPath(path: string): boolean {
  return /\.mdenc$/i.test(path);
}

export function isMarkdownPath(path: string): boolean {
  return /\.(md|markdown)$/i.test(path);
}

export function isTextLikePath(path: string): boolean {
  return !/\.(png|jpe?g|gif|webp|bmp|ico|tiff?|psd|pdf|zip|tar|gz|tgz|bz2|xz|7z|rar|mp3|wav|ogg|flac|m4a|mp4|mov|avi|mkv|webm|woff2?|ttf|otf|eot|wasm|exe|dll|so|dylib|bin|class|jar|dmg|iso)$/i.test(
    path,
  );
}

export function ensureExtension(name: string, extension: string): string {
  return name.toLowerCase().endsWith(extension.toLowerCase()) ? name : `${name}${extension}`;
}

/**
 * Hidden paths are never exposed by the vault UI or API: every dot-prefixed
 * segment (`.obsidian`, `.git`, `.github`, `.gitkeep`, …) and `node_modules`.
 */
export function isHiddenVaultPath(path: string): boolean {
  return path.split("/").some((segment) => {
    if (!segment) return false;
    return segment.startsWith(".") || RESERVED_SEGMENTS.has(segment.toLowerCase());
  });
}

/** Ancestor folder paths of a file/folder, outermost first. `a/b/c.md` → `["a", "a/b"]`. */
export function ancestorFolders(path: string): string[] {
  const segments = path.split("/").filter(Boolean);
  const folders: string[] = [];
  for (let i = 0; i < segments.length - 1; i += 1) {
    folders.push(segments.slice(0, i + 1).join("/"));
  }
  return folders;
}

export type PathValidationResult =
  | { ok: true; path: string }
  | { ok: false; error: string };

/**
 * Validate a path inside the vault. Used by both the client forms and the
 * server API routes. Hidden segments are rejected, except the special
 * `<folder>/.gitkeep` marker when `allowGitkeep` is set (folder creation).
 */
export function validateVaultPath(
  input: unknown,
  options: { allowGitkeep?: boolean } = {},
): PathValidationResult {
  if (typeof input !== "string") {
    return { ok: false, error: "A file path is required." };
  }
  const trimmed = input.trim();
  if (!trimmed) {
    return { ok: false, error: "A file path is required." };
  }
  if (trimmed.includes("\\")) {
    return { ok: false, error: "Use forward slashes (/) in paths." };
  }
  if (trimmed.length > MAX_PATH_LENGTH) {
    return { ok: false, error: "That path is too long." };
  }
  if (INVALID_SEGMENT_CHARS.test(trimmed)) {
    return {
      ok: false,
      error: 'Paths cannot contain any of these characters: < > : " | ? *',
    };
  }
  if (trimmed.startsWith("/") || trimmed.endsWith("/")) {
    return { ok: false, error: "Paths must be relative to the vault root (no leading or trailing slash)." };
  }
  const segments = trimmed.split("/");
  if (segments.some((segment) => segment.length === 0)) {
    return { ok: false, error: "Paths cannot contain empty folder names." };
  }

  const lastIndex = segments.length - 1;
  for (let i = 0; i < segments.length; i += 1) {
    const segment = segments[i] as string;
    if (segment === "." || segment === "..") {
      return { ok: false, error: "Paths cannot contain '.' or '..' segments." };
    }
    if (segment.startsWith(".")) {
      const isGitkeep =
        Boolean(options.allowGitkeep) && i === lastIndex && segment === ".gitkeep" && lastIndex > 0;
      if (!isGitkeep) {
        return { ok: false, error: "Hidden files and folders (names starting with '.') are not accessible." };
      }
    }
    if (RESERVED_SEGMENTS.has(segment.toLowerCase())) {
      return { ok: false, error: `'${segment}' is a reserved folder name.` };
    }
    if (segment.endsWith(".") || segment.endsWith(" ")) {
      return { ok: false, error: "File and folder names cannot end with a period or a space." };
    }
  }

  return { ok: true, path: segments.join("/") };
}

export function isPathWithin(path: string, folder: string): boolean {
  return path === folder || path.startsWith(`${folder}/`);
}

/* -------------------------------------------------------------------------- */
/*                              Vault file tree                               */
/* -------------------------------------------------------------------------- */

function compareNodes(a: TreeNode, b: TreeNode): number {
  if (a.type !== b.type) return a.type === "folder" ? -1 : 1;
  return a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true });
}

function sortFolder(folder: FolderNode): void {
  folder.children.sort(compareNodes);
  for (const child of folder.children) {
    if (child.type === "folder") sortFolder(child);
  }
}

/** Convert the flat GitHub tree into a sorted, collapsible folder hierarchy. */
export function buildFileTree(entries: TreeEntry[]): FolderNode {
  const root: FolderNode = { type: "folder", name: "", path: "", children: [] };
  const folders = new Map<string, FolderNode>([["", root]]);

  const ensureFolder = (folderPath: string): FolderNode => {
    if (!folderPath) return root;
    const existing = folders.get(folderPath);
    if (existing) return existing;
    const parent = ensureFolder(getParentDir(folderPath));
    const node: FolderNode = {
      type: "folder",
      name: getBaseName(folderPath),
      path: folderPath,
      children: [],
    };
    folders.set(folderPath, node);
    parent.children.push(node);
    return node;
  };

  for (const entry of entries) {
    if (entry.type === "tree" && !isHiddenVaultPath(entry.path)) {
      ensureFolder(entry.path);
    }
  }

  for (const entry of entries) {
    if (entry.type !== "blob" || isHiddenVaultPath(entry.path)) continue;
    const parent = ensureFolder(getParentDir(entry.path));
    if (parent.children.some((child) => child.type === "file" && child.path === entry.path)) {
      continue;
    }
    const file: FileNode = {
      type: "file",
      name: getBaseName(entry.path),
      path: entry.path,
      sha: entry.sha,
      ...(entry.size !== undefined ? { size: entry.size } : {}),
    };
    parent.children.push(file);
  }

  sortFolder(root);
  return root;
}

export function collectFiles(node: TreeNode): FileNode[] {
  if (node.type === "file") return [node];
  return node.children.flatMap((child) => collectFiles(child));
}

export function findFile(node: TreeNode, path: string): FileNode | null {
  if (node.type === "file") return node.path === path ? node : null;
  for (const child of node.children) {
    const match = findFile(child, path);
    if (match) return match;
  }
  return null;
}

export function findFolder(node: TreeNode, path: string): FolderNode | null {
  if (node.type === "file") return null;
  if (node.path === path) return node;
  for (const child of node.children) {
    if (child.type === "folder" && isPathWithin(path, child.path)) {
      const match = findFolder(child, path);
      if (match) return match;
    }
  }
  return null;
}

/* -------------------------------------------------------------------------- */
/*                              Wikilink helpers                              */
/* -------------------------------------------------------------------------- */

export interface ParsedWikilink {
  /** Original text inside `[[...]]`. */
  raw: string;
  /** Link target without `#heading` or `|alias` (may be empty for same-note links). */
  target: string;
  /** Heading reference after `#`, without the `#`. */
  heading: string;
  /** Display alias after `|`, if any. */
  alias: string;
  /** Text to show for the link when no custom children are given. */
  display: string;
}

export function parseWikilinkInner(inner: string): ParsedWikilink {
  const pipe = inner.indexOf("|");
  const left = (pipe === -1 ? inner : inner.slice(0, pipe)).trim();
  const alias = (pipe === -1 ? "" : inner.slice(pipe + 1)).trim();
  const hash = left.indexOf("#");
  const target = (hash === -1 ? left : left.slice(0, hash)).trim();
  const heading = (hash === -1 ? "" : left.slice(hash + 1)).trim();
  const display = alias || (target && heading ? `${target} > ${heading}` : target || heading || inner.trim());
  return { raw: inner, target, heading, alias, display };
}

const WIKILINK_TARGET_EXT = /\.(md|markdown|mdenc)$/i;

function markdownKey(path: string): string {
  return path.toLowerCase().replace(/\.(md|markdown)$/i, "");
}

/**
 * Resolve a wikilink target to a file path in the vault, mirroring Obsidian's
 * "shortest path when possible" behaviour: same folder first, then vault root,
 * then shortest path.
 */
export function resolveWikilinkTarget(
  target: string,
  fromPath: string,
  files: readonly { path: string }[],
): string | null {
  const raw = target.trim().replace(/\\/g, "/");
  if (!raw) return fromPath;
  const lower = raw.toLowerCase();
  const wantsEncrypted = lower.endsWith(".mdenc");
  const stem = lower.replace(WIKILINK_TARGET_EXT, "");
  if (!stem) return null;

  const candidates = files
    .filter((file) => {
      const pathLower = file.path.toLowerCase();
      if (wantsEncrypted) return pathLower.endsWith(".mdenc");
      return /\.(md|markdown)$/i.test(pathLower);
    })
    .map((file) => file.path);

  if (!candidates.length) return null;

  const matchKey = (path: string): string => {
    const base = getBaseName(path).toLowerCase();
    return wantsEncrypted
      ? base.replace(/\.mdenc$/i, "")
      : base.replace(/\.(md|markdown)$/i, "");
  };

  if (stem.includes("/")) {
    const exact = candidates
      .filter((path) => {
        const key = markdownKey(path).replace(/\.mdenc$/i, "");
        return key === stem;
      })
      .sort((a, b) => a.length - b.length);
    if (exact[0]) return exact[0];
    const suffix = candidates
      .filter((path) => {
        const key = markdownKey(path).replace(/\.mdenc$/i, "");
        return key.endsWith(`/${stem}`);
      })
      .sort((a, b) => a.length - b.length);
    return suffix[0] ?? null;
  }

  const byName = candidates.filter((path) => matchKey(path) === stem);
  if (!byName.length) return null;

  const fromDir = getParentDir(fromPath);
  const sameFolder = byName.find((path) => getParentDir(path) === fromDir);
  if (sameFolder) return sameFolder;
  const atRoot = byName.find((path) => !path.includes("/"));
  if (atRoot) return atRoot;
  return byName.sort((a, b) => a.length - b.length || a.localeCompare(b))[0] ?? null;
}

/** Where a missing wikilink target should be created (same folder as the source note by default). */
export function suggestWikilinkPath(target: string, fromPath: string): string {
  const raw = target
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\.\//, "")
    .replace(/^\/+|\/+$/g, "");
  if (!raw) return "";
  const withExt = /\.(md|markdown|mdenc)$/i.test(raw) ? raw : `${raw}.md`;
  if (withExt.includes("/")) return joinPath(withExt);
  return joinPath(getParentDir(fromPath), withExt);
}
