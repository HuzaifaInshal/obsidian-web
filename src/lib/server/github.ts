import type { Octokit } from "@octokit/rest";
import { base64ToBytes } from "@/lib/crypto";
import { MAX_TEXT_FILE_BYTES } from "@/lib/constants";
import { isEncryptedPath, isHiddenVaultPath } from "@/lib/paths";
import {
  getVaultConfig,
  readCachedBlob,
  readCachedTree,
  vaultCacheKey,
  writeCachedBlob,
  writeCachedTree,
} from "@/lib/server/config";
import { HttpError, getErrorStatus } from "@/lib/server/http";
import type { FileResponse, TreeEntry, VaultTreeResponse } from "@/types/vault";

function stripBase64Whitespace(value: string): string {
  return value.replace(/\s+/g, "");
}

/**
 * GET the vault tree from the GitHub Git Trees API.
 * Results are cached in-memory for a few seconds per server instance; pass
 * `refresh: true` to bypass the cache (`?refresh=1`).
 */
export async function getVaultTree(
  octokit: Octokit,
  options: { refresh?: boolean } = {},
): Promise<VaultTreeResponse> {
  const { owner, repo, branch } = getVaultConfig();
  const key = vaultCacheKey({ owner, repo, branch });

  if (!options.refresh) {
    const cached = readCachedTree(key);
    if (cached) {
      return {
        owner,
        repo,
        branch,
        sha: cached.sha,
        entries: cached.entries,
        truncated: cached.truncated,
        fetchedAt: cached.fetchedAt,
        cached: true,
      };
    }
  }

  const { data } = await octokit.git.getTree({
    owner,
    repo,
    tree_sha: branch,
    recursive: "1",
  });

  const entries: TreeEntry[] = [];
  for (const item of data.tree) {
    if (!item.path || !item.sha) continue;
    if (item.type !== "blob" && item.type !== "tree") continue;
    if (isHiddenVaultPath(item.path)) continue;
    entries.push({
      path: item.path,
      type: item.type,
      sha: item.sha,
      ...(typeof item.size === "number" ? { size: item.size } : {}),
    });
  }

  const fetchedAt = new Date().toISOString();
  const value = {
    sha: data.sha,
    entries,
    truncated: Boolean(data.truncated),
    fetchedAt,
  };
  writeCachedTree(key, value);

  return {
    owner,
    repo,
    branch,
    ...value,
    cached: false,
  };
}

/**
 * Fetch a single file via the GitHub Contents API and return its decoded
 * content plus the blob `sha` required for subsequent updates/deletes.
 */
export async function readVaultFile(octokit: Octokit, path: string): Promise<FileResponse> {
  const { owner, repo, branch } = getVaultConfig();
  const { data } = await octokit.repos.getContent({ owner, repo, path, ref: branch });

  if (Array.isArray(data) || data.type !== "file") {
    throw new HttpError(400, "This path is a directory, not a note.");
  }

  const size = typeof data.size === "number" ? data.size : 0;
  if (size > MAX_TEXT_FILE_BYTES) {
    throw new HttpError(
      413,
      "This file is larger than the 1 MB GitHub Contents API limit and cannot be opened in the browser.",
      "TOO_LARGE",
    );
  }

  const base64Content =
    typeof data.content === "string" && data.encoding === "base64"
      ? stripBase64Whitespace(data.content)
      : "";

  // The Contents API returns an empty `content` field both for 0-byte files
  // (encoding "base64", size 0) and for files larger than 1 MB (encoding
  // "none" / size over the limit). Only the former is a readable empty file.
  let bytes: Uint8Array<ArrayBuffer>;
  if (!base64Content) {
    if (data.encoding === "none" || size > MAX_TEXT_FILE_BYTES) {
      throw new HttpError(
        413,
        "GitHub did not return this file's content (it may be larger than 1 MB).",
        "TOO_LARGE",
      );
    }
    bytes = new Uint8Array(0);
  } else {
    try {
      bytes = base64ToBytes(base64Content);
    } catch {
      throw new HttpError(502, "GitHub returned file content that could not be decoded.");
    }
  }

  const encrypted = isEncryptedPath(data.path);

  // Detect binary files: NUL bytes or invalid UTF-8.
  let text: string | null = null;
  const hasNullByte = bytes.includes(0);
  if (!hasNullByte) {
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      text = null;
    }
  }

  const name = data.name || path.slice(path.lastIndexOf("/") + 1);
  if (text === null) {
    return {
      path: data.path,
      name,
      sha: data.sha,
      size: size || bytes.byteLength,
      encoding: "base64",
      content: base64Content,
      isBinary: true,
      isEncrypted: encrypted,
    };
  }

  return {
    path: data.path,
    name,
    sha: data.sha,
    size: size || bytes.byteLength,
    encoding: "utf-8",
    content: text,
    isBinary: false,
    isEncrypted: encrypted,
  };
}

/**
 * Fetch and cache a Git blob's UTF-8 text by its blob SHA. Returns null for
 * binary/unreadable blobs and for blobs that vanished (stale tree). Auth and
 * rate-limit failures are re-thrown so callers can surface them.
 */
export async function fetchBlobText(octokit: Octokit, sha: string): Promise<string | null> {
  const cached = readCachedBlob(sha);
  if (cached !== undefined) return cached;

  const { owner, repo } = getVaultConfig();
  try {
    const { data } = await octokit.git.getBlob({ owner, repo, file_sha: sha });
    if (data.encoding !== "base64" || typeof data.content !== "string") return null;
    const bytes = base64ToBytes(stripBase64Whitespace(data.content));
    if (bytes.includes(0)) return null;
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    writeCachedBlob(sha, text);
    return text;
  } catch (error) {
    const status = getErrorStatus(error);
    if (status === 401 || status === 403 || status === 429) {
      throw error;
    }
    return null;
  }
}

/** Run an async worker over items with bounded concurrency, preserving order. */
export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const workers = Array.from({ length: Math.min(Math.max(1, limit), items.length) }, async () => {
    for (;;) {
      const index = nextIndex;
      nextIndex += 1;
      if (index >= items.length) return;
      results[index] = await worker(items[index] as T, index);
    }
  });
  await Promise.all(workers);
  return results;
}
