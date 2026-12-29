"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { apiFetch, errorMessage } from "@/lib/api-client";
import {
  getBookmarksSnapshot,
  getServerBookmarksSnapshot,
  removeStoredBookmark,
  renameStoredBookmark,
  subscribeBookmarks,
  toggleStoredBookmark,
} from "@/lib/bookmarks";
import {
  MIN_PASSWORD_LENGTH,
  cryptoErrorMessage,
  decryptText,
  encryptText,
} from "@/lib/crypto";
import { getEditorHandle } from "@/lib/editor-bridge";
import { excelLiteStarterContent, isExcelLitePath } from "@/lib/excellite";
import { extractOutline } from "@/lib/markdown";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import {
  buildFileTree,
  collectFiles,
  displayFileName,
  findFolder,
  getBaseName,
  getParentDir,
  isEncryptedPath,
  noteRouteUrl,
  noteTitle,
  parseWikilinkInner,
  resolveWikilinkTarget,
  validateVaultPath,
} from "@/lib/paths";
import { isTabDirty, isTabReadable } from "@/lib/tabs";
import { createId } from "@/lib/utils";
import type {
  BacklinksResponse,
  BacklinksState,
  ConfirmOptions,
  DeleteFileResponse,
  FileNode,
  FileResponse,
  FolderNode,
  LeftTab,
  ModalState,
  OutlineItem,
  PutFileResponse,
  RightTab,
  SelectionVariant,
  ShellUser,
  Tab,
  TabJump,
  TabKind,
  ToastItem,
  ToastVariant,
  VaultMeta,
  VaultTreeResponse,
  ViewMode,
} from "@/types/vault";

type MobileDrawer = "left" | "right" | null;

export interface VaultContextValue {
  user: ShellUser;

  /* Vault tree */
  tree: VaultTreeResponse | null;
  meta: VaultMeta | null;
  files: FileNode[];
  fileTree: FolderNode;
  treeLoading: boolean;
  treeRefreshing: boolean;
  treeError: string | null;
  vaultRevision: number;
  refreshTree: (force?: boolean) => Promise<boolean>;
  syncVault: () => Promise<void>;

  /* Tabs + notes */
  tabs: Tab[];
  activeTabId: string | null;
  activeTab: Tab | null;
  viewMode: ViewMode;
  setViewMode: (mode: ViewMode) => void;
  toggleViewMode: () => void;
  activateTab: (tabId: string) => void;
  closeTab: (tabId: string) => Promise<void>;
  openFile: (path: string, options?: { line?: number; heading?: string }) => Promise<void>;
  openWikilink: (inner: string, fromPath: string) => Promise<void>;
  showHome: () => void;
  openNewNote: (
    encrypted: boolean,
    options?: { initialName?: string; initialFolder?: string },
  ) => void;
  createNewNote: (input: { path: string; encrypted: boolean; password: string }) => void;
  updateTabContent: (tabId: string, content: string) => void;
  setTabSelectionVariant: (tabId: string, variant: SelectionVariant) => void;
  saveTab: (tabId: string) => Promise<boolean>;
  saveActiveTab: () => Promise<boolean>;
  unlockTab: (tabId: string, password: string) => Promise<void>;
  lockTab: (tabId: string) => Promise<void>;
  deleteTab: (tabId: string) => Promise<void>;
  renameTab: (tabId: string, newPath: string) => Promise<void>;
  createFolder: (folderPath: string) => Promise<void>;
  applySelectionCrypto: (
    tabId: string,
    action: "encrypt" | "decrypt",
    password: string,
  ) => Promise<void>;

  /* Right sidebar data */
  backlinks: BacklinksState;
  refreshBacklinks: () => void;
  jumpToOutline: (item: OutlineItem) => void;
  jumpToTag: (tag: string) => void;

  /* Layout */
  isMobile: boolean;
  leftOpen: boolean;
  rightOpen: boolean;
  leftWidth: number;
  rightWidth: number;
  setLeftWidth: (width: number) => void;
  setRightWidth: (width: number) => void;
  toggleLeftSidebar: () => void;
  toggleRightSidebar: () => void;
  leftTab: LeftTab;
  setLeftTab: (tab: LeftTab) => void;
  rightTab: RightTab;
  setRightTab: (tab: RightTab) => void;
  mobileDrawer: MobileDrawer;
  openMobileDrawer: (side: Exclude<MobileDrawer, null>) => void;
  closeMobileDrawer: () => void;
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  searchFocusNonce: number;
  openGlobalSearch: (initialQuery?: string) => void;

  /* Bookmarks (localStorage, per browser) */
  bookmarks: readonly string[];
  toggleBookmark: (path: string) => void;
  removeBookmark: (path: string) => void;

  /* Modals, confirmations, toasts */
  modal: ModalState | null;
  openModal: (modal: ModalState) => void;
  closeModal: () => void;
  confirmOptions: ConfirmOptions | null;
  confirm: (options: ConfirmOptions) => Promise<boolean>;
  settleConfirm: (result: boolean) => void;
  toasts: ToastItem[];
  addToast: (message: string, variant?: ToastVariant) => string;
  dismissToast: (id: string) => void;
}

const VaultContext = createContext<VaultContextValue | null>(null);

export function useVault(): VaultContextValue {
  const context = useContext(VaultContext);
  if (!context) {
    throw new Error("useVault must be used inside <VaultProvider>.");
  }
  return context;
}

function normalizeHeadingText(value: string): string {
  return value.replace(/\s+/g, " ").trim().toLowerCase();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function emptyTabFields(): Pick<Tab, "loading" | "saving" | "error" | "binary" | "jump" | "selectionVariant"> {
  return {
    loading: true,
    saving: false,
    error: null,
    binary: false,
    jump: null,
    selectionVariant: "none",
  };
}

export function VaultProvider({ user, children }: { user: ShellUser; children: ReactNode }) {
  const isMobile = useMediaQuery("(max-width: 1023px)");
  const router = useRouter();
  const bookmarks = useSyncExternalStore(
    subscribeBookmarks,
    getBookmarksSnapshot,
    getServerBookmarksSnapshot,
  );

  /* ------------------------------ Vault tree ------------------------------ */
  const [tree, setTree] = useState<VaultTreeResponse | null>(null);
  const [treeLoading, setTreeLoading] = useState(true);
  const [treeRefreshing, setTreeRefreshing] = useState(false);
  const [treeError, setTreeError] = useState<string | null>(null);
  const [vaultRevision, setVaultRevision] = useState(0);
  const treeRequestRef = useRef(0);

  /* -------------------------------- Tabs --------------------------------- */
  const [tabs, setTabs] = useState<Tab[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const [viewMode, setViewModeState] = useState<ViewMode>("edit");
  const jumpNonceRef = useRef(0);
  const pendingOpenRef = useRef<Map<string, string>>(new Map());

  /* ------------------------------- Layout -------------------------------- */
  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
  const [leftWidth, setLeftWidthState] = useState(264);
  const [rightWidth, setRightWidthState] = useState(296);
  const [leftTab, setLeftTabState] = useState<LeftTab>("files");
  const [rightTab, setRightTabState] = useState<RightTab>("backlinks");
  const [mobileDrawerState, setMobileDrawer] = useState<MobileDrawer>(null);
  // Drawers only exist on mobile viewports; widen to desktop hides them.
  const mobileDrawer = isMobile ? mobileDrawerState : null;
  const [searchQuery, setSearchQuery] = useState("");
  const [searchFocusNonce, setSearchFocusNonce] = useState(0);

  /* --------------------------- Modals + toasts --------------------------- */
  const [modal, setModal] = useState<ModalState | null>(null);
  const [confirmOptions, setConfirmOptions] = useState<ConfirmOptions | null>(null);
  const confirmResolverRef = useRef<((result: boolean) => void) | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  /* ------------------------------ Backlinks ------------------------------ */
  const [backlinksResult, setBacklinksResult] = useState<{
    key: string;
    state: BacklinksState;
  } | null>(null);
  const [backlinksNonce, setBacklinksNonce] = useState(0);

  /* ------------------------------- Toasts -------------------------------- */
  const dismissToast = useCallback((id: string) => {
    const timer = toastTimersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    setToasts((previous) => previous.filter((toast) => toast.id !== id));
  }, []);

  const addToast = useCallback(
    (message: string, variant: ToastVariant = "info"): string => {
      const id = createId("toast");
      setToasts((previous) => [...previous.slice(-3), { id, message, variant }]);
      const timer = setTimeout(() => dismissToast(id), variant === "error" ? 7000 : 4200);
      toastTimersRef.current.set(id, timer);
      return id;
    },
    [dismissToast],
  );

  useEffect(() => {
    const timers = toastTimersRef.current;
    return () => {
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
    };
  }, []);

  /* ------------------------------ Confirm -------------------------------- */
  const confirm = useCallback((options: ConfirmOptions): Promise<boolean> => {
    confirmResolverRef.current?.(false);
    return new Promise<boolean>((resolve) => {
      confirmResolverRef.current = resolve;
      setConfirmOptions(options);
    });
  }, []);

  const settleConfirm = useCallback((result: boolean) => {
    const resolve = confirmResolverRef.current;
    confirmResolverRef.current = null;
    setConfirmOptions(null);
    resolve?.(result);
  }, []);

  /* ----------------------------- Tree loading ---------------------------- */
  const refreshTree = useCallback(async (force = false): Promise<boolean> => {
    const requestId = ++treeRequestRef.current;
    if (force) setTreeRefreshing(true);
    else setTreeLoading(true);
    setTreeError(null);
    try {
      const data = await apiFetch<VaultTreeResponse>(`/api/tree${force ? "?refresh=1" : ""}`);
      if (requestId !== treeRequestRef.current) return false;
      setTree(data);
      return true;
    } catch (error) {
      if (requestId === treeRequestRef.current) {
        setTreeError(errorMessage(error, "Could not load the vault tree from GitHub."));
      }
      return false;
    } finally {
      if (requestId === treeRequestRef.current) {
        setTreeLoading(false);
        setTreeRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    // Deferred a tick so the initial state update happens outside the effect body.
    const timer = setTimeout(() => {
      void refreshTree(false);
    }, 0);
    return () => clearTimeout(timer);
  }, [refreshTree]);

  const refreshAfterMutation = useCallback(() => {
    void refreshTree(true).then((ok) => {
      if (ok) setVaultRevision((value) => value + 1);
    });
  }, [refreshTree]);

  const syncVault = useCallback(async () => {
    const ok = await refreshTree(true);
    if (ok) {
      setVaultRevision((value) => value + 1);
      addToast("Vault synced with GitHub.", "success");
    } else {
      addToast("Could not sync the vault with GitHub.", "error");
    }
  }, [refreshTree, addToast]);

  const fileTree = useMemo<FolderNode>(
    () => buildFileTree(tree?.entries ?? []),
    [tree],
  );
  const files = useMemo<FileNode[]>(() => collectFiles(fileTree), [fileTree]);
  const meta = useMemo<VaultMeta | null>(
    () => (tree ? { owner: tree.owner, repo: tree.repo, branch: tree.branch } : null),
    [tree],
  );

  const activeTab = useMemo<Tab | null>(
    () => tabs.find((tab) => tab.id === activeTabId) ?? null,
    [tabs, activeTabId],
  );
  const activeTabRef = useRef<Tab | null>(activeTab);
  const tabsRef = useRef<Tab[]>(tabs);
  useEffect(() => {
    activeTabRef.current = activeTab;
    tabsRef.current = tabs;
  }, [activeTab, tabs]);

  /**
   * Keep the browser URL in sync with the open note (`/note/<path>`), without
   * reloading the workspace: Next.js updates the route (and the per-note page
   * metadata/PWA manifest) while the shared `(vault)` layout keeps all tabs
   * and editor state alive.
   */
  const syncUrlForPath = useCallback(
    (path: string | null, mode: "push" | "replace" = "push") => {
      if (typeof window === "undefined") return;
      const target = path ? noteRouteUrl(path) : "/";
      try {
        const current = decodeURIComponent(window.location.pathname);
        const next = decodeURIComponent(target);
        if (current === next) return;
      } catch {
        if (window.location.pathname === target) return;
      }
      if (mode === "replace") router.replace(target, { scroll: false });
      else router.push(target, { scroll: false });
    },
    [router],
  );

  /* ------------------------------ Bookmarks ------------------------------ */
  const toggleBookmark = useCallback(
    (path: string) => {
      const added = toggleStoredBookmark(path);
      addToast(
        added
          ? `Bookmarked "${displayFileName(path)}". It will appear on the homepage.`
          : `Removed "${displayFileName(path)}" from bookmarks.`,
        "success",
      );
    },
    [addToast],
  );

  const removeBookmark = useCallback(
    (path: string) => {
      removeStoredBookmark(path);
      addToast(`Removed "${displayFileName(path)}" from bookmarks.`, "info");
    },
    [addToast],
  );

  /* ------------------------------ Tab helpers ---------------------------- */
  const setViewMode = useCallback((mode: ViewMode) => {
    setViewModeState(mode);
  }, []);

  const toggleViewMode = useCallback(() => {
    const tab = activeTabRef.current;
    if (!tab) return;
    if (tab.kind === "encrypted" && !tab.unlocked) {
      addToast("Unlock the note before switching to reading view.", "info");
      return;
    }
    if (!isTabReadable(tab)) return;
    // Edit ↔ Reading (Split moves to Reading first).
    setViewModeState((previous) => (previous === "edit" ? "reading" : "edit"));
  }, [addToast]);

  const patchTab = useCallback((tabId: string, patch: Partial<Tab>) => {
    setTabs((previous) =>
      previous.map((tab) => (tab.id === tabId ? { ...tab, ...patch } : tab)),
    );
  }, []);

  const updateTabContent = useCallback((tabId: string, content: string) => {
    setTabs((previous) =>
      previous.map((tab) => {
        if (tab.id !== tabId) return tab;
        if (tab.content === content && !tab.saveError) return tab;
        return { ...tab, content, saveError: null };
      }),
    );
  }, []);

  const setTabSelectionVariant = useCallback((tabId: string, variant: SelectionVariant) => {
    setTabs((previous) => {
      const index = previous.findIndex((tab) => tab.id === tabId);
      if (index === -1) return previous;
      const tab = previous[index] as Tab;
      if (tab.selectionVariant === variant) return previous;
      const next = previous.slice();
      next[index] = { ...tab, selectionVariant: variant };
      return next;
    });
  }, []);

  const setTabJump = useCallback((tabId: string, jump: TabJump) => {
    setTabs((previous) =>
      previous.map((tab) => (tab.id === tabId ? { ...tab, jump } : tab)),
    );
  }, []);

  const nextJump = useCallback((options: { line?: number; heading?: string }): TabJump | null => {
    if (options.line === undefined && options.heading === undefined) return null;
    jumpNonceRef.current += 1;
    const jump: TabJump = { nonce: jumpNonceRef.current };
    if (options.line !== undefined) jump.line = options.line;
    if (options.heading !== undefined) jump.heading = options.heading;
    return jump;
  }, []);

  const removeTabs = useCallback(
    (ids: Set<string>) => {
      if (ids.size === 0) return;
      const currentTabs = tabsRef.current;
      const currentActive = activeTabId;
      if (currentActive && ids.has(currentActive)) {
        const activeIndex = currentTabs.findIndex((tab) => tab.id === currentActive);
        let nextActive: string | null = null;
        for (let i = activeIndex - 1; i >= 0; i -= 1) {
          const candidate = currentTabs[i];
          if (candidate && !ids.has(candidate.id)) {
            nextActive = candidate.id;
            break;
          }
        }
        if (!nextActive) {
          for (let i = activeIndex + 1; i < currentTabs.length; i += 1) {
            const candidate = currentTabs[i];
            if (candidate && !ids.has(candidate.id)) {
              nextActive = candidate.id;
              break;
            }
          }
        }
        setActiveTabId(nextActive);
        const nextTab = nextActive
          ? currentTabs.find((candidate) => candidate.id === nextActive) ?? null
          : null;
        if (nextTab && !nextTab.isNew) syncUrlForPath(nextTab.path, "replace");
        else syncUrlForPath(null, "replace");
      }
      setTabs((previous) => previous.filter((tab) => !ids.has(tab.id)));
    },
    [activeTabId, syncUrlForPath],
  );

  /* --------------------------- Loading file text ------------------------- */
  const loadTabContent = useCallback(
    async (tabId: string, path: string, requestedKind: TabKind): Promise<void> => {
      try {
        const file = await apiFetch<FileResponse>(`/api/file?path=${encodeURIComponent(path)}`);
        setTabs((previous) =>
          previous.map((tab) => {
            if (tab.id !== tabId) return tab;
            if (file.isBinary) {
              return {
                ...tab,
                loading: false,
                binary: true,
                error: null,
                name: file.name,
                sha: file.sha,
                size: file.size,
                content: "",
                savedContent: "",
                unlocked: true,
                selectionVariant: "none" as const,
              };
            }
            if (file.isEncrypted || requestedKind === "encrypted") {
              return {
                ...tab,
                loading: false,
                binary: false,
                error: null,
                kind: "encrypted" as const,
                name: file.name,
                sha: file.sha,
                size: file.size,
                encryptedPayload: file.content,
                content: "",
                savedContent: "",
                unlocked: false,
                password: "",
                selectionVariant: "none" as const,
              };
            }
            return {
              ...tab,
              loading: false,
              binary: false,
              error: null,
              kind: "text" as const,
              name: file.name,
              sha: file.sha,
              size: file.size,
              content: file.content,
              savedContent: file.content,
              unlocked: true,
              password: "",
              selectionVariant: "none" as const,
            };
          }),
        );
      } catch (error) {
        const message = errorMessage(error, "Could not load this note from the vault.");
        setTabs((previous) =>
          previous.map((tab) =>
            tab.id === tabId ? { ...tab, loading: false, error: message } : tab,
          ),
        );
      } finally {
        if (pendingOpenRef.current.get(path) === tabId) {
          pendingOpenRef.current.delete(path);
        }
      }
    },
    [],
  );

  /* ------------------------------- Open file ----------------------------- */
  const openFile = useCallback(
    async (rawPath: string, options: { line?: number; heading?: string } = {}): Promise<void> => {
      const path = rawPath.replace(/^\/+|\/+$/g, "");
      if (!path) return;
      setMobileDrawer(null);

      const applyJumpViewMode = () => {
        if (options.heading !== undefined) {
          setViewModeState("reading");
        } else if (options.line !== undefined) {
          setViewModeState((previous) => (previous === "reading" ? "edit" : previous));
        }
      };
      const jump = nextJump(options);

      const currentTabs = tabsRef.current;
      const existing = currentTabs.find((tab) => tab.path === path);
      if (existing) {
        setActiveTabId(existing.id);
        syncUrlForPath(path);
        applyJumpViewMode();
        if (jump) setTabJump(existing.id, jump);
        if (existing.error && !existing.loading) {
          patchTab(existing.id, { loading: true, error: null });
          pendingOpenRef.current.set(path, existing.id);
          void loadTabContent(existing.id, existing.path, existing.kind);
        }
        return;
      }

      const pendingId = pendingOpenRef.current.get(path);
      if (pendingId) {
        setActiveTabId(pendingId);
        syncUrlForPath(path);
        applyJumpViewMode();
        if (jump) setTabJump(pendingId, jump);
        return;
      }

      const kind: TabKind = isEncryptedPath(path) ? "encrypted" : "text";
      const id = createId("tab");
      pendingOpenRef.current.set(path, id);
      const newTab: Tab = {
        id,
        path,
        name: getBaseName(path),
        kind,
        content: "",
        savedContent: "",
        isNew: false,
        ...emptyTabFields(),
        unlocked: kind === "text",
        password: "",
        jump,
      };
      setTabs((previous) => [...previous, newTab]);
      setActiveTabId(id);
      syncUrlForPath(path);
      applyJumpViewMode();
      await loadTabContent(id, path, kind);
    },
    [loadTabContent, nextJump, patchTab, setTabJump, syncUrlForPath],
  );

  /* ------------------------------ Wikilinks ------------------------------ */
  const openWikilink = useCallback(
    async (inner: string, fromPath: string): Promise<void> => {
      const parsed = parseWikilinkInner(inner);
      const cleanTarget = parsed.target.trim();
      const resolved = cleanTarget
        ? resolveWikilinkTarget(cleanTarget, fromPath, files)
        : fromPath;

      if (resolved) {
        if (parsed.heading) await openFile(resolved, { heading: parsed.heading });
        else await openFile(resolved);
        return;
      }

      // Missing target: prompt to create it, prefilled from the link text.
      const targetPath = cleanTarget.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
      const parent = getParentDir(targetPath);
      const stem = getBaseName(targetPath).replace(/\.(md|markdown|mdenc)$/i, "");
      const encrypted = /\.mdenc$/i.test(targetPath);
      const folder = parent || getParentDir(fromPath);
      setModal({
        type: "new-note",
        encrypted,
        initialName: stem,
        initialFolder: folder,
      });
    },
    [files, openFile],
  );

  /* ------------------------------ New notes ------------------------------ */
  const openNewNote = useCallback(
    (
      encrypted: boolean,
      options: { initialName?: string; initialFolder?: string } = {},
    ) => {
      const current = activeTabRef.current;
      const fallbackFolder = current ? getParentDir(current.path) : "";
      setModal({
        type: "new-note",
        encrypted,
        initialName: options.initialName,
        initialFolder: options.initialFolder ?? fallbackFolder,
      });
    },
    [],
  );

  const createNewNote = useCallback(
    (input: { path: string; encrypted: boolean; password: string }) => {
      const validated = validateVaultPath(input.path);
      if (!validated.ok) throw new Error(validated.error);
      const path = validated.path;
      const encrypted = input.encrypted;
      if (encrypted && !isEncryptedPath(path)) {
        throw new Error("Encrypted notes must end with the .mdenc extension.");
      }
      if (!encrypted && isEncryptedPath(path)) {
        throw new Error("Use 'New encrypted note' to create .mdenc files.");
      }
      if (encrypted && input.password.length < MIN_PASSWORD_LENGTH) {
        throw new Error(`Use a password of at least ${MIN_PASSWORD_LENGTH} characters.`);
      }
      const lowerPath = path.toLowerCase();
      if (
        tabsRef.current.some((tab) => tab.path.toLowerCase() === lowerPath) ||
        files.some((file) => file.path.toLowerCase() === lowerPath)
      ) {
        throw new Error("A note with that path already exists.");
      }

      const kind: TabKind = encrypted ? "encrypted" : "text";
      const initialContent =
        !encrypted && isExcelLitePath(path) ? excelLiteStarterContent(path) : "";
      const tab: Tab = {
        id: createId("tab"),
        path,
        name: getBaseName(path),
        kind,
        content: initialContent,
        savedContent: "",
        isNew: true,
        loading: false,
        saving: false,
        error: null,
        saveError: null,
        binary: false,
        unlocked: true,
        password: encrypted ? input.password : "",
        jump: null,
        selectionVariant: "none",
        ...(encrypted ? { encryptedPayload: undefined } : {}),
      };
      setTabs((previous) => [...previous, tab]);
      setActiveTabId(tab.id);
      // Unsaved notes have no GitHub path yet, so the address bar returns to
      // the vault home until the note is saved and gets its own `/note/...` URL.
      syncUrlForPath(null, "replace");
      setViewModeState((previous) => (previous === "reading" ? "edit" : previous));
      if (encrypted) {
        addToast("Encrypted note created in memory. Save to commit it to GitHub.", "info");
      } else if (isExcelLitePath(path)) {
        addToast("Excel Lite sheet created in memory. Save to commit it to GitHub.", "info");
      }
    },
    [addToast, files, syncUrlForPath],
  );

  /* ------------------------------ Save + PUT ----------------------------- */
  const saveTab = useCallback(
    async (tabId: string): Promise<boolean> => {
      const currentTabs = tabsRef.current;
      const tab = currentTabs.find((candidate) => candidate.id === tabId);
      if (!tab) return false;
      if (tab.loading || tab.saving || tab.binary || tab.error) return false;
      if (tab.kind === "encrypted" && !tab.unlocked) return false;
      if (!isTabDirty(tab)) return true;
      if (tab.kind === "encrypted" && !tab.password) {
        addToast("Unlock the encrypted note before saving it.", "error");
        return false;
      }

      const snapshotContent = tab.content;
      const snapshotPassword = tab.password;
      const wasNew = tab.isNew;
      patchTab(tabId, { saving: true, saveError: null });

      try {
        let contentToCommit = snapshotContent;
        let freshEncryptedPayload: string | undefined;
        if (tab.kind === "encrypted") {
          // Auto re-encrypt on every save: fresh random salt + IV inside.
          try {
            freshEncryptedPayload = await encryptText(snapshotContent, snapshotPassword);
          } catch (error) {
            throw new Error(cryptoErrorMessage(error));
          }
          contentToCommit = freshEncryptedPayload;
        }

        const body: Record<string, unknown> = {
          path: tab.path,
          content: contentToCommit,
        };
        if (tab.sha) body.sha = tab.sha;

        const result = await apiFetch<PutFileResponse>("/api/file", {
          method: "PUT",
          body: JSON.stringify(body),
        });

        setTabs((previous) =>
          previous.map((candidate) => {
            if (candidate.id !== tabId) return candidate;
            return {
              ...candidate,
              sha: result.sha,
              isNew: false,
              saving: false,
              saveError: null,
              savedContent: snapshotContent,
              ...(candidate.kind === "encrypted"
                ? {
                    encryptedPayload:
                      freshEncryptedPayload ?? candidate.encryptedPayload,
                  }
                : {}),
            };
          }),
        );
        addToast(
          wasNew ? "Note created on GitHub." : "Changes committed to GitHub.",
          "success",
        );
        if (wasNew && activeTabRef.current?.id === tabId) {
          syncUrlForPath(tab.path, "push");
        }
        refreshAfterMutation();
        return true;
      } catch (error) {
        const message = errorMessage(error, "Could not save this note to GitHub.");
        patchTab(tabId, { saving: false, saveError: message });
        addToast(message, "error");
        return false;
      }
    },
    [addToast, patchTab, refreshAfterMutation, syncUrlForPath],
  );

  const saveActiveTab = useCallback(async (): Promise<boolean> => {
    const tab = activeTabRef.current;
    if (!tab) return false;
    return saveTab(tab.id);
  }, [saveTab]);

  /* -------------------------- Unlock + lock notes ------------------------ */
  const unlockTab = useCallback(
    async (tabId: string, password: string): Promise<void> => {
      const tab = tabsRef.current.find((candidate) => candidate.id === tabId);
      if (!tab || tab.kind !== "encrypted") {
        throw new Error("This tab is not an encrypted note.");
      }
      if (!tab.encryptedPayload) {
        throw new Error("This encrypted note has no stored payload to decrypt.");
      }
      let plaintext: string;
      try {
        plaintext = await decryptText(tab.encryptedPayload, password);
      } catch (error) {
        throw new Error(cryptoErrorMessage(error));
      }
      setTabs((previous) =>
        previous.map((candidate) => {
          if (candidate.id !== tabId || candidate.kind !== "encrypted") return candidate;
          return {
            ...candidate,
            unlocked: true,
            content: plaintext,
            savedContent: plaintext,
            password,
            error: null,
            saveError: null,
            selectionVariant: "none",
          };
        }),
      );
    },
    [],
  );

  const lockTab = useCallback(
    async (tabId: string): Promise<void> => {
      const tab = tabsRef.current.find((candidate) => candidate.id === tabId);
      if (!tab || tab.kind !== "encrypted" || !tab.unlocked) return;
      if (tab.saving) {
        addToast("Wait for the save to finish before locking this note.", "info");
        return;
      }

      if (isTabDirty(tab)) {
        const neverSaved = !tab.encryptedPayload;
        const ok = await confirm({
          title: neverSaved ? "Discard this unsaved encrypted note?" : "Lock without saving?",
          message: neverSaved
            ? "This encrypted note has never been committed to GitHub. Locking it now will discard the decrypted text and close the tab."
            : "This note has unsaved changes. Locking it now will wipe the decrypted text and your unsaved edits will be lost.",
          confirmLabel: neverSaved ? "Discard and close" : "Discard changes & lock",
          cancelLabel: "Keep editing",
          danger: true,
        });
        if (!ok) return;
        if (neverSaved) {
          removeTabs(new Set([tabId]));
          addToast("Unsaved encrypted note discarded. Memory wiped.", "info");
          return;
        }
      }

      setTabs((previous) =>
        previous.map((candidate) => {
          if (candidate.id !== tabId) return candidate;
          return {
            ...candidate,
            unlocked: false,
            content: "",
            savedContent: "",
            password: "",
            saveError: null,
            selectionVariant: "none",
          };
        }),
      );
      addToast("Note locked. Decrypted text and password were wiped from memory.", "info");
    },
    [addToast, confirm, removeTabs],
  );

  /* ------------------------------ Close tab ------------------------------ */
  const closeTab = useCallback(
    async (tabId: string): Promise<void> => {
      const tab = tabsRef.current.find((candidate) => candidate.id === tabId);
      if (!tab) return;
      if (tab.saving) {
        addToast("Wait for the save to finish before closing this tab.", "info");
        return;
      }
      if (isTabDirty(tab)) {
        const ok = await confirm({
          title: "Close unsaved note?",
          message:
            tab.kind === "encrypted"
              ? `"${displayFileName(tab.path)}" has unsaved changes. Closing the tab will discard them and lock the note.`
              : `"${displayFileName(tab.path)}" has unsaved changes that have not been committed to GitHub.`,
          confirmLabel: "Close without saving",
          cancelLabel: "Keep editing",
          danger: true,
        });
        if (!ok) return;
      }
      removeTabs(new Set([tabId]));
    },
    [addToast, confirm, removeTabs],
  );

  const activateTab = useCallback(
    (tabId: string) => {
      setActiveTabId(tabId);
      const tab = tabsRef.current.find((candidate) => candidate.id === tabId);
      if (tab) syncUrlForPath(tab.isNew ? null : tab.path);
    },
    [syncUrlForPath],
  );

  /* -------------------------------- Delete ------------------------------- */
  const deleteTab = useCallback(
    async (tabId: string): Promise<void> => {
      const currentTabs = tabsRef.current;
      const tab = currentTabs.find((candidate) => candidate.id === tabId);
      if (!tab) return;
      if (tab.saving) {
        addToast("Wait for the current operation to finish.", "info");
        return;
      }
      if (tab.isNew) {
        const ok = await confirm({
          title: "Discard this unsaved note?",
          message: `"${displayFileName(tab.path)}" has never been committed to GitHub. Discarding it removes it from memory.`,
          confirmLabel: "Discard note",
          cancelLabel: "Cancel",
          danger: true,
        });
        if (!ok) return;
        removeTabs(new Set([tabId]));
        return;
      }
      if (!tab.sha) {
        addToast("This note cannot be deleted right now. Refresh the vault and try again.", "error");
        return;
      }
      const repoLabel = tree?.repo ? `${tree.owner}/${tree.repo}` : "the vault repository";
      const ok = await confirm({
        title: `Delete "${displayFileName(tab.path)}"?`,
        message: `This commits a deletion of "${tab.path}" to ${repoLabel} on GitHub.${
          isTabDirty(tab) ? " Unsaved changes in this tab will also be lost." : ""
        }`,
        confirmLabel: "Delete from GitHub",
        cancelLabel: "Cancel",
        danger: true,
      });
      if (!ok) return;

      patchTab(tabId, { saving: true, saveError: null });
      try {
        await apiFetch<DeleteFileResponse>("/api/file", {
          method: "DELETE",
          body: JSON.stringify({ path: tab.path, sha: tab.sha }),
        });
        removeStoredBookmark(tab.path);
        removeTabs(new Set([tabId]));
        addToast("Note deleted from GitHub.", "success");
        refreshAfterMutation();
      } catch (error) {
        const message = errorMessage(error, "Could not delete this note from GitHub.");
        patchTab(tabId, { saving: false, saveError: message });
        addToast(message, "error");
      }
    },
    [addToast, confirm, patchTab, refreshAfterMutation, removeTabs, tree],
  );

  /* -------------------------------- Rename ------------------------------- */
  const renameTab = useCallback(
    async (tabId: string, rawNewPath: string): Promise<void> => {
      const tab = tabsRef.current.find((candidate) => candidate.id === tabId);
      if (!tab) throw new Error("This note is no longer open.");
      if (tab.isNew) throw new Error("Save the note before renaming it.");
      if (tab.loading || tab.error) throw new Error("Wait for the note to finish loading first.");
      if (tab.saving) throw new Error("Wait for the current operation to finish.");
      if (isTabDirty(tab)) throw new Error("Save your changes before renaming this note.");
      if (!tab.sha) throw new Error("This note has no repository SHA. Refresh the vault and try again.");

      const validated = validateVaultPath(rawNewPath);
      if (!validated.ok) throw new Error(validated.error);
      const newPath = validated.path;
      if (newPath === tab.path) throw new Error("Enter a different name or path.");
      if (tab.kind === "encrypted" && !isEncryptedPath(newPath)) {
        throw new Error("Encrypted notes must keep the .mdenc extension.");
      }
      if (tab.kind === "text" && isEncryptedPath(newPath)) {
        throw new Error("Use 'New encrypted note' to create .mdenc files.");
      }
      const lowerNew = newPath.toLowerCase();
      if (
        files.some((file) => file.path.toLowerCase() === lowerNew) ||
        tabsRef.current.some(
          (candidate) => candidate.id !== tabId && candidate.path.toLowerCase() === lowerNew,
        )
      ) {
        throw new Error("A note already exists at that path.");
      }
      if (findFolder(fileTree, newPath)) {
        throw new Error("A folder already exists at that path.");
      }

      let payload: string;
      if (tab.kind === "encrypted") {
        if (!tab.encryptedPayload) {
          throw new Error("This encrypted note has no stored payload to rename.");
        }
        payload = tab.encryptedPayload;
      } else {
        payload = tab.content;
      }

      const oldPath = tab.path;
      const oldSha = tab.sha;
      const created = await apiFetch<PutFileResponse>("/api/file", {
        method: "PUT",
        body: JSON.stringify({ path: newPath, content: payload }),
      });

      try {
        await apiFetch<DeleteFileResponse>("/api/file", {
          method: "DELETE",
          body: JSON.stringify({ path: oldPath, sha: oldSha }),
        });
      } catch (deleteError) {
        // Roll back the copy so the old note stays in place.
        try {
          await apiFetch<DeleteFileResponse>("/api/file", {
            method: "DELETE",
            body: JSON.stringify({ path: newPath, sha: created.sha }),
          });
          throw new Error(
            `Could not remove the old path, so the note was not renamed. ${errorMessage(deleteError)}`,
          );
        } catch (rollbackError) {
          if (rollbackError instanceof Error && rollbackError.message.startsWith("Could not remove the old path")) {
            throw rollbackError;
          }
          refreshAfterMutation();
          throw new Error(
            "Rename partially failed: both the old and new paths exist on GitHub. Refresh the vault and remove the duplicate.",
          );
        }
      }

      setTabs((previous) =>
        previous.map((candidate) => {
          if (candidate.id !== tabId) return candidate;
          return {
            ...candidate,
            path: newPath,
            name: getBaseName(newPath),
            sha: created.sha,
            jump: null,
          };
        }),
      );
      renameStoredBookmark(oldPath, newPath);
      syncUrlForPath(newPath, "replace");
      addToast("Note renamed.", "success");
      refreshAfterMutation();
    },
    [addToast, fileTree, files, refreshAfterMutation, syncUrlForPath],
  );

  /* ----------------------------- Create folder --------------------------- */
  const createFolder = useCallback(
    async (rawFolder: string): Promise<void> => {
      const validated = validateVaultPath(rawFolder);
      if (!validated.ok) throw new Error(validated.error);
      const folder = validated.path;
      const lower = folder.toLowerCase();
      if (findFolder(fileTree, folder)) throw new Error("That folder already exists.");
      if (
        files.some(
          (file) => file.path.toLowerCase() === lower || file.path.toLowerCase().startsWith(`${lower}/`),
        )
      ) {
        throw new Error("A folder or file already exists at that path.");
      }
      if (
        tabsRef.current.some(
          (tab) => tab.path.toLowerCase() === lower || tab.path.toLowerCase().startsWith(`${lower}/`),
        )
      ) {
        throw new Error("An open note already uses that folder.");
      }

      await apiFetch<PutFileResponse>("/api/file", {
        method: "PUT",
        body: JSON.stringify({ path: `${folder}/.gitkeep`, content: "\n" }),
      });
      addToast(`Folder created: ${folder}`, "success");
      refreshAfterMutation();
    },
    [addToast, fileTree, files, refreshAfterMutation],
  );

  /* ----------------------- Selection encrypt / decrypt ------------------- */
  const applySelectionCrypto = useCallback(
    async (tabId: string, action: "encrypt" | "decrypt", password: string): Promise<void> => {
      const handle = getEditorHandle(tabId);
      if (!handle) {
        throw new Error("Open the note in the editor before encrypting or decrypting text.");
      }
      const details = handle.getSelectionDetails();

      if (action === "encrypt") {
        if (details.from === details.to || !details.text.trim()) {
          throw new Error("Select the text you want to encrypt first.");
        }
        if (password.length < MIN_PASSWORD_LENGTH) {
          throw new Error(`Use a password of at least ${MIN_PASSWORD_LENGTH} characters.`);
        }
        let payload: string;
        try {
          payload = await encryptText(details.text, password);
        } catch (error) {
          throw new Error(cryptoErrorMessage(error));
        }
        const ok = handle.wrapSelectionWithEncryptedBlock(payload);
        if (!ok) throw new Error("Select the text you want to encrypt first.");
        addToast(
          "Selection encrypted into an mdenc block. Save (Ctrl/⌘+S) to commit the change.",
          "success",
        );
        return;
      }

      const block = details.encryptedBlock;
      if (!block) {
        throw new Error("Place the cursor inside an mdenc block (or select it) to decrypt it.");
      }
      let plaintext: string;
      try {
        plaintext = await decryptText(block.payload, password);
      } catch (error) {
        throw new Error(cryptoErrorMessage(error));
      }
      handle.replaceRange(block.from, block.to, plaintext);
      addToast("Snippet decrypted in the editor. Save (Ctrl/⌘+S) to commit the change.", "success");
    },
    [addToast],
  );

  /* ------------------------------- Backlinks ----------------------------- */
  const eligibleForBacklinks = Boolean(
    activeTab && !activeTab.loading && !activeTab.error && !activeTab.binary,
  );
  const activePathForBacklinks = activeTab?.path ?? null;
  const activeIdForBacklinks = activeTab?.id ?? null;
  const backlinksKey =
    eligibleForBacklinks && activePathForBacklinks && activeIdForBacklinks
      ? `${activeIdForBacklinks}\u0000${activePathForBacklinks}\u0000${vaultRevision}\u0000${backlinksNonce}`
      : null;

  // Derive the visible state from the latest matching response: a changed tab,
  // vault revision or refresh nonce reads as "loading" without an effect reset.
  const backlinks = useMemo<BacklinksState>(() => {
    if (!backlinksKey) return { loading: false, error: null, items: [] };
    if (backlinksResult && backlinksResult.key === backlinksKey) {
      return backlinksResult.state;
    }
    return { loading: true, error: null, items: [] };
  }, [backlinksKey, backlinksResult]);

  useEffect(() => {
    if (!backlinksKey || !activePathForBacklinks) return;
    const controller = new AbortController();
    const title = noteTitle(activePathForBacklinks);
    const timer = setTimeout(async () => {
      try {
        const response = await apiFetch<BacklinksResponse>(
          `/api/search?backlink=${encodeURIComponent(title)}`,
          { signal: controller.signal },
        );
        if (controller.signal.aborted) return;
        setBacklinksResult({
          key: backlinksKey,
          state: { loading: false, error: null, items: response.backlinks },
        });
      } catch (error) {
        if (controller.signal.aborted) return;
        setBacklinksResult({
          key: backlinksKey,
          state: {
            loading: false,
            error: errorMessage(error, "Could not load backlinks."),
            items: [],
          },
        });
      }
    }, 180);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [backlinksKey, activePathForBacklinks]);

  const refreshBacklinks = useCallback(() => {
    setBacklinksNonce((value) => value + 1);
  }, []);

  /* --------------------------- Outline + tags jumps ---------------------- */
  const jumpToOutline = useCallback((item: OutlineItem) => {
    const tab = activeTabRef.current;
    if (!tab || !isTabReadable(tab)) return;
    const outline = extractOutline(tab.content);
    const normalized = normalizeHeadingText(item.text);
    const sameHeading = outline.filter(
      (candidate) => normalizeHeadingText(candidate.text) === normalized,
    );
    const occurrence = Math.max(
      0,
      sameHeading.findIndex(
        (candidate) => candidate.line === item.line && candidate.index === item.index,
      ),
    );
    jumpNonceRef.current += 1;
    const jump: TabJump = {
      nonce: jumpNonceRef.current,
      heading: item.text,
      occurrence,
    };
    if (viewMode !== "reading") jump.line = item.line;
    setTabJump(tab.id, jump);
  }, [setTabJump, viewMode]);

  const jumpToTag = useCallback(
    (tag: string) => {
      const tab = activeTabRef.current;
      if (!tab || !isTabReadable(tab)) return;
      const lines = tab.content.split(/\r?\n/);
      const pattern = new RegExp(
        `(^|[^\\p{L}\\p{N}_/&#])#${escapeRegExp(tag)}(?![\\p{L}\\p{N}_/-])`,
        "u",
      );
      const lineIndex = lines.findIndex((line) => pattern.test(line));
      if (lineIndex === -1) {
        addToast(`Could not find #${tag} in the editor.`, "info");
        return;
      }
      if (viewMode === "reading") setViewModeState("split");
      jumpNonceRef.current += 1;
      setTabJump(tab.id, { nonce: jumpNonceRef.current, line: lineIndex + 1 });
    },
    [addToast, setTabJump, viewMode],
  );

  /* ------------------------------- Layout -------------------------------- */
  const setLeftWidth = useCallback((width: number) => setLeftWidthState(width), []);
  const setRightWidth = useCallback((width: number) => setRightWidthState(width), []);
  const setLeftTab = useCallback((tab: LeftTab) => setLeftTabState(tab), []);
  const setRightTab = useCallback((tab: RightTab) => setRightTabState(tab), []);
  const openMobileDrawer = useCallback(
    (side: Exclude<MobileDrawer, null>) => setMobileDrawer(side),
    [],
  );
  const closeMobileDrawer = useCallback(() => setMobileDrawer(null), []);

  /** Returns to the homepage dashboard (`/`) without closing open tabs. */
  const showHome = useCallback(() => {
    setActiveTabId(null);
    setMobileDrawer(null);
    syncUrlForPath(null, "push");
  }, [syncUrlForPath]);

  const toggleLeftSidebar = useCallback(() => {
    if (isMobile) {
      setMobileDrawer(mobileDrawer === "left" ? null : "left");
    } else {
      setLeftOpen((previous) => !previous);
    }
  }, [isMobile, mobileDrawer]);

  const toggleRightSidebar = useCallback(() => {
    if (isMobile) {
      setMobileDrawer(mobileDrawer === "right" ? null : "right");
    } else {
      setRightOpen((previous) => !previous);
    }
  }, [isMobile, mobileDrawer]);

  const openGlobalSearch = useCallback(
    (initialQuery?: string) => {
      setLeftTabState("search");
      if (initialQuery !== undefined) setSearchQuery(initialQuery);
      if (isMobile) setMobileDrawer("left");
      else setLeftOpen(true);
      setSearchFocusNonce((value) => value + 1);
    },
    [isMobile],
  );

  /* ------------------------------ Modal hooks ---------------------------- */
  const openModal = useCallback((next: ModalState) => setModal(next), []);
  const closeModal = useCallback(() => setModal(null), []);

  /* ---------------------------- Keyboard shortcuts ----------------------- */
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.isComposing || event.altKey) return;
      if (!(event.metaKey || event.ctrlKey)) return;
      const key = event.key.toLowerCase();

      // Ctrl/Cmd+S — save / commit the active note.
      if (key === "s" && !event.shiftKey) {
        event.preventDefault();
        if (modal || confirmOptions) return;
        void saveActiveTab();
        return;
      }

      // Other workspace shortcuts pause while a modal or confirmation is open.
      if (modal || confirmOptions) return;

      if (key === "o" && !event.shiftKey) {
        event.preventDefault();
        setModal({ type: "quick-switcher" });
        return;
      }
      if (key === "e" && !event.shiftKey) {
        event.preventDefault();
        toggleViewMode();
        return;
      }
      if (event.code === "Backslash" && !event.shiftKey) {
        event.preventDefault();
        toggleLeftSidebar();
        return;
      }
      if (key === "f" && event.shiftKey) {
        event.preventDefault();
        openGlobalSearch();
      }
    };

    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [
    confirmOptions,
    modal,
    openGlobalSearch,
    saveActiveTab,
    toggleLeftSidebar,
    toggleViewMode,
  ]);

  const value = useMemo<VaultContextValue>(
    () => ({
      user,
      tree,
      meta,
      files,
      fileTree,
      treeLoading,
      treeRefreshing,
      treeError,
      vaultRevision,
      refreshTree,
      syncVault,
      tabs,
      activeTabId,
      activeTab,
      viewMode,
      setViewMode,
      toggleViewMode,
      activateTab,
      closeTab,
      openFile,
      openWikilink,
      showHome,
      openNewNote,
      createNewNote,
      updateTabContent,
      setTabSelectionVariant,
      saveTab,
      saveActiveTab,
      unlockTab,
      lockTab,
      deleteTab,
      renameTab,
      createFolder,
      applySelectionCrypto,
      backlinks,
      refreshBacklinks,
      jumpToOutline,
      jumpToTag,
      isMobile,
      leftOpen,
      rightOpen,
      leftWidth,
      rightWidth,
      setLeftWidth,
      setRightWidth,
      toggleLeftSidebar,
      toggleRightSidebar,
      leftTab,
      setLeftTab,
      rightTab,
      setRightTab,
      mobileDrawer,
      openMobileDrawer,
      closeMobileDrawer,
      searchQuery,
      setSearchQuery,
      searchFocusNonce,
      openGlobalSearch,
      bookmarks,
      toggleBookmark,
      removeBookmark,
      modal,
      openModal,
      closeModal,
      confirmOptions,
      confirm,
      settleConfirm,
      toasts,
      addToast,
      dismissToast,
    }),
    [
      user,
      tree,
      meta,
      files,
      fileTree,
      treeLoading,
      treeRefreshing,
      treeError,
      vaultRevision,
      refreshTree,
      syncVault,
      tabs,
      activeTabId,
      activeTab,
      viewMode,
      setViewMode,
      toggleViewMode,
      activateTab,
      closeTab,
      openFile,
      openWikilink,
      showHome,
      openNewNote,
      createNewNote,
      updateTabContent,
      setTabSelectionVariant,
      saveTab,
      saveActiveTab,
      unlockTab,
      lockTab,
      deleteTab,
      renameTab,
      createFolder,
      applySelectionCrypto,
      backlinks,
      refreshBacklinks,
      jumpToOutline,
      jumpToTag,
      isMobile,
      leftOpen,
      rightOpen,
      leftWidth,
      rightWidth,
      setLeftWidth,
      setRightWidth,
      toggleLeftSidebar,
      toggleRightSidebar,
      leftTab,
      setLeftTab,
      rightTab,
      setRightTab,
      mobileDrawer,
      openMobileDrawer,
      closeMobileDrawer,
      searchQuery,
      setSearchQuery,
      searchFocusNonce,
      openGlobalSearch,
      bookmarks,
      toggleBookmark,
      removeBookmark,
      modal,
      openModal,
      closeModal,
      confirmOptions,
      confirm,
      settleConfirm,
      toasts,
      addToast,
      dismissToast,
    ],
  );

  return <VaultContext.Provider value={value}>{children}</VaultContext.Provider>;
}
