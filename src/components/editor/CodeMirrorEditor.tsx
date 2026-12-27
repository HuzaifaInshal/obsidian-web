"use client";

import { useEffect, useRef } from "react";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { markdown, markdownKeymap, markdownLanguage } from "@codemirror/lang-markdown";
import {
  bracketMatching,
  foldGutter,
  foldKeymap,
  indentOnInput,
  syntaxHighlighting,
} from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { EditorState } from "@codemirror/state";
import {
  drawSelection,
  dropCursor,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  rectangularSelection,
} from "@codemirror/view";
import { findMdencBlockAt } from "@/lib/mdenc-blocks";
import { registerEditorHandle, type EditorHandle, type EditorSelectionDetails } from "@/lib/editor-bridge";
import { clamp } from "@/lib/utils";
import type { SelectionVariant } from "@/types/vault";
import { obsidianEditorTheme, obsidianHighlightStyle } from "./obsidian-theme";

interface CodeMirrorEditorProps {
  tabId: string;
  value: string;
  onChange: (value: string) => void;
  onVariantChange: (variant: SelectionVariant) => void;
  autoFocus?: boolean;
  ariaLabel?: string;
}

function selectionVariantOf(state: EditorState): SelectionVariant {
  const selection = state.selection.main;
  const hasSelection = selection.from !== selection.to;
  if (hasSelection) {
    // A selection that begins inside an mdenc block (or spans from its first
    // character) is treated as a decrypt request.
    if (findMdencBlockAt(state.doc.toString(), selection.from) !== null) return "decrypt";
    if (state.sliceDoc(selection.from, selection.to).trim().length > 0) return "encrypt";
    return "none";
  }
  if (findMdencBlockAt(state.doc.toString(), selection.from) !== null) return "decrypt";
  return "none";
}

function fullSelectionDetails(view: EditorView): EditorSelectionDetails {
  const selection = view.state.selection.main;
  const docText = view.state.doc.toString();
  return {
    from: selection.from,
    to: selection.to,
    text: view.state.sliceDoc(selection.from, selection.to),
    encryptedBlock: findMdencBlockAt(docText, selection.from),
  };
}

/**
 * CodeMirror 6 Markdown editor wrapped for the vault workspace.
 * - Obsidian-dark theme + Markdown syntax highlighting (with embedded code
 *   fence languages).
 * - Controlled from the outside only when the document truly differs, so
 *   typing preserves native undo history and cursor position.
 * - Registers an imperative EditorHandle for selection encryption/decryption
 *   and search/outline line jumps.
 */
export function CodeMirrorEditor({
  tabId,
  value,
  onChange,
  onVariantChange,
  autoFocus = false,
  ariaLabel = "Markdown editor",
}: CodeMirrorEditorProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  const onVariantChangeRef = useRef(onVariantChange);
  const lastVariantRef = useRef<SelectionVariant>("none");
  const autoFocusRef = useRef(autoFocus);

  // Keep callbacks fresh without re-creating the editor on every parent render.
  useEffect(() => {
    onChangeRef.current = onChange;
    onVariantChangeRef.current = onVariantChange;
  });

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const announceVariant = (state: EditorState) => {
      const variant = selectionVariantOf(state);
      if (variant !== lastVariantRef.current) {
        lastVariantRef.current = variant;
        onVariantChangeRef.current(variant);
      }
    };

    const state = EditorState.create({
      doc: value,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightSpecialChars(),
        history(),
        drawSelection(),
        dropCursor(),
        rectangularSelection(),
        highlightActiveLine(),
        indentOnInput(),
        bracketMatching(),
        foldGutter({
          markerDOM: (open) => {
            const span = document.createElement("span");
            span.textContent = open ? "▾" : "▸";
            span.setAttribute("aria-hidden", "true");
            return span;
          },
        }),
        EditorState.tabSize.of(2),
        EditorView.lineWrapping,
        markdown({
          base: markdownLanguage,
          codeLanguages: languages,
        }),
        syntaxHighlighting(obsidianHighlightStyle),
        obsidianEditorTheme,
        keymap.of([
          ...markdownKeymap,
          ...foldKeymap,
          ...defaultKeymap,
          ...historyKeymap,
          indentWithTab,
        ]),
        EditorView.contentAttributes.of({
          "aria-label": ariaLabel,
          spellcheck: "false",
        }),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            onChangeRef.current(update.state.doc.toString());
          }
          if (update.selectionSet || update.docChanged) {
            announceVariant(update.state);
          }
        }),
      ],
    });

    const view = new EditorView({ state, parent: host });
    viewRef.current = view;

    const handle: EditorHandle = {
      getSelectionDetails: () => fullSelectionDetails(view),

      replaceRange: (from, to, insert, cursor) => {
        const currentView = viewRef.current;
        if (!currentView) return;
        const docLength = currentView.state.doc.length;
        const start = clamp(from, 0, docLength);
        const end = clamp(to, start, docLength);
        const newLength = docLength - (end - start) + insert.length;
        const nextCursor = clamp(cursor ?? start + insert.length, 0, newLength);
        currentView.dispatch({
          changes: { from: start, to: end, insert },
          selection: { anchor: nextCursor },
          scrollIntoView: true,
        });
        currentView.focus();
      },

      wrapSelectionWithEncryptedBlock: (payload) => {
        const currentView = viewRef.current;
        if (!currentView) return false;
        const selection = currentView.state.selection.main;
        if (selection.from === selection.to) return false;
        const docText = currentView.state.doc.toString();
        const before = docText.slice(0, selection.from);
        const after = docText.slice(selection.to);
        const leadingNewline = selection.from > 0 && !before.endsWith("\n") ? "\n" : "";
        const trailingNewline = selection.to < docText.length && !after.startsWith("\n") ? "\n" : "";
        const block = `${leadingNewline}\`\`\`mdenc\n${payload}\n\`\`\`${trailingNewline}`;
        currentView.dispatch({
          changes: { from: selection.from, to: selection.to, insert: block },
          selection: { anchor: selection.from + block.length },
          scrollIntoView: true,
        });
        currentView.focus();
        return true;
      },

      jumpToLine: (line) => {
        const currentView = viewRef.current;
        if (!currentView) return;
        const doc = currentView.state.doc;
        const targetLine = clamp(Math.floor(line), 1, doc.lines);
        const lineInfo = doc.line(targetLine);
        currentView.requestMeasure();
        currentView.dispatch({
          selection: { anchor: lineInfo.from },
          effects: EditorView.scrollIntoView(lineInfo.from, { y: "center" }),
        });
        currentView.focus();
      },

      focus: () => {
        viewRef.current?.focus();
      },
    };

    const unregister = registerEditorHandle(tabId, handle);

    if (autoFocusRef.current) {
      view.focus();
      view.dispatch({ selection: { anchor: view.state.doc.length }, scrollIntoView: true });
    }

    return () => {
      unregister();
      viewRef.current = null;
      view.destroy();
    };
    // The editor is created once per mounted tab. `value` at mount is the
    // initial document; later external changes flow through the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabId, ariaLabel]);

  // Sync external document changes (unlock, decryption, etc.) into the editor.
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (value === current) return;
    const selection = view.state.selection.main;
    view.dispatch({
      changes: { from: 0, to: current.length, insert: value },
      selection: {
        anchor: clamp(selection.anchor, 0, value.length),
        head: clamp(selection.head, 0, value.length),
      },
    });
  }, [value]);

  return (
    <div
      ref={hostRef}
      className="cm-host h-full w-full overflow-hidden bg-[#1e1e1e]"
      data-tab-id={tabId}
    />
  );
}
