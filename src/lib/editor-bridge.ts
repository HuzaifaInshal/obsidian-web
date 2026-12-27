import type { SelectionVariant } from "@/types/vault";
import type { MdencBlock } from "@/lib/mdenc-blocks";

/**
 * Tiny imperative bridge between React workspace state and mounted
 * CodeMirror editors. Each open tab registers one handle with methods that
 * operate on the live editor view (selection, in-place encryption/decryption,
 * line jumps).
 */

export interface EditorSelectionDetails {
  from: number;
  to: number;
  text: string;
  /** The fenced `mdenc` block containing the selection/cursor, if any. */
  encryptedBlock: MdencBlock | null;
}

export interface EditorHandle {
  /** Current primary selection plus the enclosing `mdenc` block, if any. */
  getSelectionDetails(): EditorSelectionDetails;
  /** Replace a document range and place the cursor at `cursor` (defaults to end). */
  replaceRange(from: number, to: number, insert: string, cursor?: number): void;
  /**
   * Replace the current non-empty selection with a fenced `mdenc` block that
   * contains the supplied ciphertext payload. Returns false when there is no
   * usable selection.
   */
  wrapSelectionWithEncryptedBlock(payload: string): boolean;
  /** Move the cursor to a 1-based line and scroll it into view. */
  jumpToLine(line: number): void;
  focus(): void;
}

const handles = new Map<string, EditorHandle>();

export function registerEditorHandle(tabId: string, handle: EditorHandle): () => void {
  handles.set(tabId, handle);
  return () => {
    if (handles.get(tabId) === handle) handles.delete(tabId);
  };
}

export function getEditorHandle(tabId: string): EditorHandle | undefined {
  return handles.get(tabId);
}

/** The selection variant shown by the header lock button for a given tab. */
export function selectionVariantForHandle(tabId: string): SelectionVariant {
  const handle = handles.get(tabId);
  if (!handle) return "none";
  const details = handle.getSelectionDetails();
  if (details.encryptedBlock) return "decrypt";
  if (details.from !== details.to && details.text.trim().length > 0) return "encrypt";
  return "none";
}
