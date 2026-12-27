import { HighlightStyle } from "@codemirror/language";
import { tags as t } from "@lezer/highlight";
import { EditorView } from "@codemirror/view";

/**
 * CodeMirror chrome theme tuned to the Obsidian dark palette:
 * editor #1e1e1e, text #dadada, muted #999, accent #7c3aed / #8b5cf6.
 */
export const obsidianEditorTheme = EditorView.theme(
  {
    "&": {
      height: "100%",
      backgroundColor: "#1e1e1e",
      color: "#dadada",
      fontSize: "14px",
    },
    "&.cm-focused": {
      outline: "none",
    },
    ".cm-scroller": {
      fontFamily:
        'ui-monospace, "SFMono-Regular", "SF Mono", Menlo, Consolas, "Liberation Mono", monospace',
      lineHeight: "1.7",
      overflow: "auto",
      padding: "14px 0 96px",
    },
    ".cm-content": {
      padding: "0 20px 0 8px",
      caretColor: "#c4b5fd",
      minHeight: "100%",
    },
    ".cm-line": {
      padding: "0 8px",
    },
    ".cm-gutters": {
      backgroundColor: "#1e1e1e",
      color: "#5a5a5a",
      border: "none",
      paddingLeft: "6px",
      fontSize: "11.5px",
    },
    ".cm-lineNumbers .cm-gutterElement": {
      padding: "0 6px 0 8px",
      minWidth: "28px",
    },
    ".cm-activeLineGutter": {
      backgroundColor: "transparent",
      color: "#a3a3a3",
    },
    ".cm-activeLine": {
      backgroundColor: "rgba(255, 255, 255, 0.035)",
    },
    ".cm-cursor, .cm-dropCursor": {
      borderLeftColor: "#a78bfa",
      borderLeftWidth: "2px",
    },
    "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection":
      {
        backgroundColor: "rgba(124, 58, 237, 0.36)",
      },
    ".cm-selectionMatch": {
      backgroundColor: "rgba(124, 58, 237, 0.22)",
    },
    ".cm-matchingBracket, &.cm-focused .cm-matchingBracket": {
      backgroundColor: "rgba(124, 58, 237, 0.28)",
      outline: "1px solid rgba(139, 92, 246, 0.55)",
      color: "#f3efff",
    },
    ".cm-nonmatchingBracket": {
      color: "#f87171",
    },
    ".cm-foldGutter span": {
      color: "#6b6b6b",
      cursor: "pointer",
    },
    ".cm-foldGutter .cm-gutterElement:hover span": {
      color: "#c4b5fd",
    },
    ".cm-foldPlaceholder": {
      backgroundColor: "#2f2f2f",
      border: "1px solid #3d3d3d",
      color: "#a3a3a3",
      borderRadius: "4px",
      padding: "0 5px",
      margin: "0 2px",
      fontSize: "11px",
    },
    ".cm-placeholder": {
      color: "#5f5f5f",
      fontStyle: "italic",
    },
    ".cm-panels": {
      backgroundColor: "#181818",
      color: "#dadada",
      borderColor: "#262626",
    },
    ".cm-panels.cm-panels-bottom": {
      borderTop: "1px solid #262626",
    },
    ".cm-searchMatch": {
      backgroundColor: "rgba(245, 158, 11, 0.28)",
      outline: "1px solid rgba(245, 158, 11, 0.4)",
    },
    ".cm-searchMatch.cm-searchMatch-selected": {
      backgroundColor: "rgba(124, 58, 237, 0.45)",
    },
    ".cm-tooltip": {
      backgroundColor: "#262626",
      border: "1px solid #3a3a3a",
      color: "#dadada",
      borderRadius: "6px",
      overflow: "hidden",
    },
    ".cm-tooltip-autocomplete > ul > li[aria-selected]": {
      backgroundColor: "#7c3aed",
      color: "#ffffff",
    },
  },
  { dark: true },
);

/** Syntax highlighting tuned for Markdown + embedded code fences. */
export const obsidianHighlightStyle = HighlightStyle.define([
  { tag: t.heading, color: "#c4b5fd", fontWeight: "700" },
  { tag: t.heading1, color: "#d8ccff", fontWeight: "700", fontSize: "1.45em" },
  { tag: t.heading2, color: "#cdbfff", fontWeight: "700", fontSize: "1.28em" },
  { tag: t.heading3, color: "#c4b5fd", fontWeight: "650", fontSize: "1.15em" },
  { tag: [t.heading4, t.heading5, t.heading6], color: "#b9a8f8", fontWeight: "650" },
  { tag: t.strong, color: "#f1f1f1", fontWeight: "700" },
  { tag: t.emphasis, color: "#e8e8e8", fontStyle: "italic" },
  { tag: t.strikethrough, color: "#8a8a8a", textDecoration: "line-through" },
  { tag: [t.link, t.url], color: "#a78bfa" },
  { tag: t.monospace, color: "#e2b86b" },
  { tag: t.quote, color: "#a8a8a8", fontStyle: "italic" },
  { tag: t.list, color: "#a78bfa" },
  { tag: [t.meta, t.processingInstruction], color: "#7f6df2" },
  { tag: [t.contentSeparator, t.separator], color: "#6b6b6b" },
  { tag: t.escape, color: "#f78c6c" },

  // Embedded code fences
  { tag: [t.keyword, t.controlKeyword, t.moduleKeyword, t.definitionKeyword, t.operatorKeyword], color: "#c792ea" },
  { tag: [t.string, t.character, t.docString, t.attributeValue], color: "#c3e88d" },
  { tag: [t.regexp], color: "#f78c6c" },
  { tag: [t.number, t.integer, t.float, t.bool, t.null, t.atom, t.unit], color: "#f78c6c" },
  { tag: [t.comment, t.lineComment, t.blockComment, t.docComment], color: "#6a737d", fontStyle: "italic" },
  { tag: [t.variableName, t.propertyName, t.attributeName], color: "#82aaff" },
  { tag: [t.typeName, t.className, t.namespace], color: "#ffcb6b" },
  { tag: [t.tagName, t.angleBracket], color: "#f07178" },
  { tag: [t.operator, t.punctuation, t.bracket], color: "#89ddff" },
  { tag: t.invalid, color: "#ff5370" },
]);
