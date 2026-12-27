import {
  BLOB_CACHE_MAX_ENTRIES,
  TREE_CACHE_TTL_MS,
} from "@/lib/constants";
import type { TreeEntry } from "@/types/vault";

export class VaultConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "VaultConfigurationError";
  }
}

export interface VaultConfig {
  owner: string;
  repo: string;
  branch: string;
}

/** Read the vault repository coordinates from the server environment. */
export function getVaultConfig(): VaultConfig {
  const owner = process.env.GITHUB_OWNER?.trim() ?? "";
  const repo = process.env.GITHUB_REPO?.trim() ?? "";
  const branch = process.env.GITHUB_BRANCH?.trim() || "main";
  if (!owner || !repo) {
    throw new VaultConfigurationError(
      "Vault repository is not configured. Set GITHUB_OWNER and GITHUB_REPO in your environment.",
    );
  }
  return { owner, repo, branch };
}

export function vaultCacheKey(config: VaultConfig): string {
  return `${config.owner}/${config.repo}@${config.branch}`;
}

/* -------------------------------------------------------------------------- */
/*                          Per-instance memory cache                         */
/* -------------------------------------------------------------------------- */

export interface CachedTree {
  sha: string;
  entries: TreeEntry[];
  truncated: boolean;
  fetchedAt: string;
}

interface TreeCacheEntry extends CachedTree {
  key: string;
  expiresAt: number;
}

interface VaultCacheStore {
  tree?: TreeCacheEntry;
  blobs: Map<string, string>;
}

const globalStore = globalThis as typeof globalThis & {
  __obsidianWebVaultCache?: VaultCacheStore;
};

function getStore(): VaultCacheStore {
  if (!globalStore.__obsidianWebVaultCache) {
    globalStore.__obsidianWebVaultCache = { blobs: new Map<string, string>() };
  }
  return globalStore.__obsidianWebVaultCache;
}

export function readCachedTree(key: string): CachedTree | null {
  const entry = getStore().tree;
  if (!entry || entry.key !== key || entry.expiresAt <= Date.now()) return null;
  return {
    sha: entry.sha,
    entries: entry.entries,
    truncated: entry.truncated,
    fetchedAt: entry.fetchedAt,
  };
}

export function writeCachedTree(key: string, tree: CachedTree): void {
  getStore().tree = {
    key,
    expiresAt: Date.now() + TREE_CACHE_TTL_MS,
    ...tree,
  };
}

export function invalidateTreeCache(): void {
  getStore().tree = undefined;
}

export function readCachedBlob(sha: string): string | undefined {
  const blobs = getStore().blobs;
  const value = blobs.get(sha);
  if (value !== undefined) {
    // Refresh recency (Map preserves insertion order).
    blobs.delete(sha);
    blobs.set(sha, value);
  }
  return value;
}

export function writeCachedBlob(sha: string, content: string): void {
  const blobs = getStore().blobs;
  if (blobs.has(sha)) blobs.delete(sha);
  blobs.set(sha, content);
  while (blobs.size > BLOB_CACHE_MAX_ENTRIES) {
    const oldest = blobs.keys().next().value;
    if (oldest === undefined) break;
    blobs.delete(oldest);
  }
}

export function invalidateVaultCaches(): void {
  const store = getStore();
  store.tree = undefined;
  store.blobs.clear();
}
