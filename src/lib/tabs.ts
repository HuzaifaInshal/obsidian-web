import type { SelectionVariant, Tab } from "@/types/vault";

/**
 * A tab is dirty when it has local edits that are not committed on GitHub.
 * Locked encrypted notes never hold plaintext, so they cannot be dirty.
 */
export function isTabDirty(tab: Tab): boolean {
  if (tab.loading || tab.binary || tab.error) return false;
  if (tab.kind === "encrypted" && !tab.unlocked) return false;
  return tab.isNew || tab.content !== tab.savedContent;
}

/** True when the tab holds decrypted/readable text that can be edited/previewed. */
export function isTabReadable(tab: Tab): boolean {
  if (tab.loading || tab.binary || tab.error) return false;
  return tab.kind !== "encrypted" || tab.unlocked;
}

/**
 * Derive the header lock-button mode from the current editor selection:
 *  - cursor inside an `mdenc` fenced block → decrypt snippet
 *  - non-empty text selection → encrypt selection
 *  - otherwise → none
 */
export function selectionVariantFrom(
  docText: string,
  hasEncryptedBlock: boolean,
  selectionText: string,
  hasSelection: boolean,
): SelectionVariant {
  if (hasEncryptedBlock) return "decrypt";
  if (hasSelection && selectionText.trim().length > 0) return "encrypt";
  void docText;
  return "none";
}
