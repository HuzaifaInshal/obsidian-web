import type { Element, ElementContent, Root } from "hast";

const DEFAULT_TITLES: Record<string, string> = {
  info: "Info",
  note: "Note",
  tip: "Tip",
  hint: "Hint",
  faq: "FAQ",
  warning: "Warning",
  caution: "Caution",
  danger: "Danger",
  error: "Error",
  success: "Success",
  check: "Success",
  done: "Done",
  question: "Question",
  help: "Help",
  quote: "Quote",
  cite: "Quote",
  example: "Example",
  abstract: "Abstract",
  summary: "Summary",
  tldr: "TL;DR",
  todo: "Todo",
  bug: "Bug",
  failure: "Failure",
  fail: "Failure",
  missing: "Missing",
  important: "Important",
};

function defaultTitleFor(type: string): string {
  const known = DEFAULT_TITLES[type];
  if (known) return known;
  const words = type.split(/[-_]+/).filter(Boolean);
  if (words.length === 0) return "Note";
  return words.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
}

function textOf(node: ElementContent): string {
  if (node.type === "text") return node.value;
  if (node.type === "element") return node.children.map((child) => textOf(child)).join("");
  return "";
}

function trimLeadingWhitespace(children: ElementContent[]): ElementContent[] {
  const result = [...children];
  while (result.length > 0) {
    const first = result[0];
    if (!first) break;
    if (first.type === "text") {
      const trimmed = first.value.replace(/^\s+/, "");
      if (!trimmed) {
        result.shift();
        continue;
      }
      if (trimmed !== first.value) {
        result[0] = { type: "text", value: trimmed };
      }
      break;
    }
    if (first.type === "element") break;
    result.shift();
  }
  return result;
}

/**
 * Split a paragraph's inline children at the first newline (soft break). Text
 * before the newline belongs to the callout marker/title line; everything
 * after it becomes callout content.
 */
function splitFirstLine(children: ElementContent[]): { firstLine: string; rest: ElementContent[] } {
  let firstLine = "";
  let broken = false;
  const rest: ElementContent[] = [];

  for (const child of children) {
    if (broken) {
      rest.push(child);
      continue;
    }
    if (child.type === "text") {
      const newline = child.value.indexOf("\n");
      if (newline === -1) {
        firstLine += child.value;
      } else {
        firstLine += child.value.slice(0, newline);
        const after = child.value.slice(newline + 1);
        if (after.length > 0) rest.push({ type: "text", value: after });
        broken = true;
      }
    } else if (child.type === "element") {
      // Inline element on the marker line (e.g. a bold title) — flatten to text.
      firstLine += textOf(child).replace(/\n/g, " ");
    }
  }

  return { firstLine, rest: trimLeadingWhitespace(rest) };
}

function hasContent(children: ElementContent[]): boolean {
  return children.some(
    (child) =>
      child.type === "element" || (child.type === "text" && child.value.trim().length > 0),
  );
}

/**
 * Convert Obsidian callout blockquotes:
 *
 *   > [!info]
 *   > Body
 *   > [!faq]- Collapsed by default
 *   > [!note]+ Expanded by default
 *
 * into clickable `<details class="callout" data-callout="info">` elements with
 * a `<summary>` title and a `.callout-content` body. `-` starts collapsed,
 * `+` starts expanded; callouts without a fold marker start expanded.
 */
function convertBlockquote(blockquote: Element): Element | null {
  const first = blockquote.children[0];
  if (!first || first.type !== "element" || first.tagName !== "p") return null;

  const { firstLine, rest } = splitFirstLine(first.children);
  const match = /^\[!([A-Za-z][A-Za-z0-9_-]*)\]([+-]?)(?:\s+([\s\S]*))?$/.exec(firstLine.trim());
  if (!match) return null;

  const rawType = match[1] ?? "note";
  const fold = match[2] ?? "";
  const title = (match[3] ?? "").trim() || defaultTitleFor(rawType.toLowerCase());
  const type = rawType.toLowerCase();

  const contentChildren: ElementContent[] = [];
  if (hasContent(rest)) {
    contentChildren.push({ type: "element", tagName: "p", properties: {}, children: rest });
  }
  contentChildren.push(...blockquote.children.slice(1));

  const details: Element = {
    type: "element",
    tagName: "details",
    properties: {
      className: fold ? ["callout", "is-collapsible"] : ["callout"],
      "data-callout": type,
      ...(fold === "-" ? {} : { open: true }),
    },
    children: [
      {
        type: "element",
        tagName: "summary",
        properties: { className: ["callout-title"] },
        children: [
          {
            type: "element",
            tagName: "span",
            properties: { className: ["callout-icon"], "aria-hidden": "true" },
            children: [],
          },
          {
            type: "element",
            tagName: "span",
            properties: { className: ["callout-title-inner"] },
            children: [{ type: "text", value: title }],
          },
        ],
      },
      {
        type: "element",
        tagName: "div",
        properties: { className: ["callout-content"] },
        children: contentChildren,
      },
    ],
  };

  return details;
}

function transformNode(node: ElementContent): ElementContent {
  if (node.type !== "element") return node;
  // Visit children first so nested callouts/blockquotes inside a callout body
  // are already converted when the outer blockquote is wrapped.
  node.children = node.children.map((child) => transformNode(child));
  if (node.tagName === "blockquote") {
    // A plain blockquote can contain nested blockquotes; convert this level if
    // its first paragraph starts with a callout marker.
    return convertBlockquote(node) ?? node;
  }
  return node;
}

export default function rehypeCallouts() {
  return (tree: Root) => {
    tree.children = tree.children.map((child) =>
      child.type === "element" ? transformNode(child) : child,
    );
  };
}
