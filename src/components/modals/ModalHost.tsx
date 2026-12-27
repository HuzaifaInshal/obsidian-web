"use client";

import { useVault } from "@/components/workspace/VaultProvider";
import { GraphModal } from "./GraphModal";
import { NewFolderModal } from "./NewFolderModal";
import { NewNoteModal } from "./NewNoteModal";
import { QuickSwitcher } from "./QuickSwitcher";
import { RenameModal } from "./RenameModal";
import { SelectionCryptoModal } from "./SelectionCryptoModal";
import { SettingsModal } from "./SettingsModal";

/** Renders whichever vault modal is currently active. */
export function ModalHost() {
  const { modal } = useVault();
  if (!modal) return null;

  switch (modal.type) {
    case "quick-switcher":
      return <QuickSwitcher />;
    case "new-note":
      return (
        <NewNoteModal
          encrypted={modal.encrypted}
          initialName={modal.initialName}
          initialFolder={modal.initialFolder}
        />
      );
    case "new-folder":
      return <NewFolderModal initialFolder={modal.initialFolder} />;
    case "rename":
      return <RenameModal tabId={modal.tabId} />;
    case "settings":
      return <SettingsModal />;
    case "graph":
      return <GraphModal />;
    case "selection-crypto":
      return <SelectionCryptoModal tabId={modal.tabId} action={modal.action} />;
    default:
      return null;
  }
}
