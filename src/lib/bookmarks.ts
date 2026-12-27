/**
 * Tiny localStorage-backed bookmark store for vault note paths.
 *
 * Bookmarks are a per-browser convenience only (never sent to GitHub), stored
 * as a JSON string array under one key and shared across components through
 * `useSyncExternalStore`. The server snapshot is always empty so SSR and the
 * first hydration pass match; the real list is read on the client.
 */
const STORAGE_KEY = "obsidian-web:bookmarks:v1";

const EMPTY_BOOKMARKS: readonly string[] = Object.freeze([]);
const listeners = new Set<() => void>();
let cachedSnapshot: readonly string[] | null = null;

function sanitize(value: unknown): readonly string[] {
  if (!Array.isArray(value)) return EMPTY_BOOKMARKS;
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const path = item.trim().replace(/^\/+|\/+$/g, "");
    if (!path || seen.has(path)) continue;
    seen.add(path);
    result.push(path);
    if (result.length >= 200) break;
  }
  return result.length > 0 ? result : EMPTY_BOOKMARKS;
}

function readFromStorage(): readonly string[] {
  if (typeof window === "undefined") return EMPTY_BOOKMARKS;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return EMPTY_BOOKMARKS;
    return sanitize(JSON.parse(raw) as unknown);
  } catch {
    return EMPTY_BOOKMARKS;
  }
}

function updateStorage(next: readonly string[]): void {
  cachedSnapshot = next;
  if (typeof window !== "undefined") {
    try {
      if (next.length === 0) window.localStorage.removeItem(STORAGE_KEY);
      else window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Private mode or quota exceeded: keep the in-memory list for this session.
    }
  }
  for (const listener of listeners) listener();
}

export function getBookmarksSnapshot(): readonly string[] {
  if (typeof window === "undefined") return EMPTY_BOOKMARKS;
  if (cachedSnapshot === null) cachedSnapshot = readFromStorage();
  return cachedSnapshot;
}

export function getServerBookmarksSnapshot(): readonly string[] {
  return EMPTY_BOOKMARKS;
}

export function subscribeBookmarks(onStoreChange: () => void): () => void {
  listeners.add(onStoreChange);
  if (typeof window === "undefined") return () => undefined;
  const onStorage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== STORAGE_KEY) return;
    cachedSnapshot = null;
    onStoreChange();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(onStoreChange);
    window.removeEventListener("storage", onStorage);
  };
}

/** Adds or removes a note path; returns true when the note is now bookmarked. */
export function toggleStoredBookmark(rawPath: string): boolean {
  const path = rawPath.trim().replace(/^\/+|\/+$/g, "");
  if (!path) return false;
  const current = getBookmarksSnapshot();
  if (current.includes(path)) {
    updateStorage(current.filter((item) => item !== path));
    return false;
  }
  updateStorage([...current, path]);
  return true;
}

export function removeStoredBookmark(rawPath: string): void {
  const path = rawPath.trim().replace(/^\/+|\/+$/g, "");
  const current = getBookmarksSnapshot();
  if (!path || !current.includes(path)) return;
  updateStorage(current.filter((item) => item !== path));
}

/** Keeps a bookmark pointing at the right note after a rename/move. */
export function renameStoredBookmark(oldPath: string, newPath: string): void {
  const current = getBookmarksSnapshot();
  if (!current.includes(oldPath)) return;
  updateStorage(
    current.map((item) => (item === oldPath ? newPath : item)).filter((item, index, all) => all.indexOf(item) === index),
  );
}
