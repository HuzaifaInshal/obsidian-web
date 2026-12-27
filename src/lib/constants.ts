/**
 * Client-safe constants shared between the browser UI and server route handlers.
 * (Server-only secrets are read in `src/lib/server/config.ts`.)
 */
export const MAX_TEXT_FILE_BYTES = 1_000_000; // GitHub Contents API hard limit
export const MAX_UPLOAD_BYTES = 950_000; // Leave headroom for base64 encoding
export const MAX_SEARCH_FILE_BYTES = 300_000;
export const MAX_SEARCH_FILES = 300;
export const MAX_GRAPH_FILES = 200;
export const MAX_SEARCH_MATCHES_PER_FILE = 5;

export const NOTE_EXTENSION = ".md";
export const ENCRYPTED_EXTENSION = ".mdenc";

export const TREE_CACHE_TTL_MS = 10_000;
export const BLOB_CACHE_MAX_ENTRIES = 600;

/** Auth.js JWT session lifetime (seconds). Shared by auth.ts and token refresh. */
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;
