export type ViewMode = "edit" | "split" | "reading";
export type LeftTab = "files" | "search";
export type RightTab = "backlinks" | "outline" | "tags";
export type SelectionVariant = "none" | "encrypt" | "decrypt";

export interface TreeEntry {
  path: string;
  type: "blob" | "tree";
  sha: string;
  size?: number;
}

export interface VaultTreeResponse {
  owner: string;
  repo: string;
  branch: string;
  sha: string;
  entries: TreeEntry[];
  truncated: boolean;
  fetchedAt: string;
  cached?: boolean;
}

export interface FileResponse {
  path: string;
  name: string;
  sha: string;
  size: number;
  encoding: "utf-8" | "base64";
  content: string;
  isBinary: boolean;
  isEncrypted: boolean;
}

export interface PutFileResponse {
  path: string;
  sha: string;
  commitSha: string;
  message: string;
}

export interface DeleteFileResponse {
  ok: true;
  path: string;
  commitSha: string;
  message: string;
}

export interface SearchResultItem {
  path: string;
  name: string;
  kind: "filename" | "content";
  line?: number;
  preview?: string;
  matchStart?: number;
  matchLength?: number;
}

export interface SearchResponse {
  query: string;
  results: SearchResultItem[];
  total: number;
  truncated: boolean;
  scanned: number;
  encryptedSkipped: number;
}

export interface BacklinkMatch {
  line: number;
  preview: string;
  matchStart: number;
  matchLength: number;
}

export interface BacklinkFile {
  path: string;
  name: string;
  title: string;
  count: number;
  matches: BacklinkMatch[];
}

export interface BacklinksResponse {
  query: string;
  backlinks: BacklinkFile[];
  scanned: number;
  truncated: boolean;
  encryptedSkipped: number;
}

export interface GraphNode {
  id: string;
  title: string;
}

export interface GraphLink {
  source: string;
  target: string;
}

export interface GraphResponse {
  nodes: GraphNode[];
  links: GraphLink[];
  scanned: number;
  truncated: boolean;
  encryptedSkipped: number;
}

export interface FileNode {
  type: "file";
  name: string;
  path: string;
  sha: string;
  size?: number;
}

export interface FolderNode {
  type: "folder";
  name: string;
  path: string;
  children: TreeNode[];
}

export type TreeNode = FolderNode | FileNode;

export interface OutlineItem {
  index: number;
  level: number;
  text: string;
  line: number;
}

export interface TagCount {
  tag: string;
  count: number;
}

export type TabKind = "text" | "encrypted";

export interface TabJump {
  nonce: number;
  /** 1-based editor line to reveal. */
  line?: number;
  /** Heading text to reveal in the preview. */
  heading?: string;
  /** Zero-based occurrence when several headings share the same text. */
  occurrence?: number;
}

export interface Tab {
  id: string;
  path: string;
  name: string;
  kind: TabKind;
  /** Editor text. For a locked encrypted tab this is always empty. */
  content: string;
  /** Last content known to be committed (or loaded) on GitHub. */
  savedContent: string;
  sha?: string;
  isNew: boolean;
  loading: boolean;
  saving: boolean;
  error: string | null;
  /** Last save failure; shown inline without replacing the editor. */
  saveError?: string | null;
  binary: boolean;
  size?: number;
  /** Last known ciphertext payload of a `.mdenc` note (never plaintext). */
  encryptedPayload?: string;
  /** True when the plaintext is decrypted in memory (always true for text tabs). */
  unlocked: boolean;
  /** In-memory only. Never persisted to storage, cookies, URLs or logs. */
  password: string;
  jump: TabJump | null;
  selectionVariant: SelectionVariant;
}

export interface BacklinksState {
  loading: boolean;
  error: string | null;
  items: BacklinkFile[];
}

export type ModalState =
  | { type: "quick-switcher" }
  | {
      type: "new-note";
      encrypted: boolean;
      initialName?: string;
      initialFolder?: string;
    }
  | { type: "new-folder"; initialFolder?: string }
  | { type: "rename"; tabId: string }
  | { type: "settings" }
  | { type: "graph" }
  | { type: "selection-crypto"; tabId: string; action: "encrypt" | "decrypt" };

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

export type ToastVariant = "info" | "success" | "error";

export interface ToastItem {
  id: string;
  message: string;
  variant: ToastVariant;
}

export interface ShellUser {
  login: string;
  name: string | null;
  image: string | null;
}

export interface VaultMeta {
  owner: string;
  repo: string;
  branch: string;
}
