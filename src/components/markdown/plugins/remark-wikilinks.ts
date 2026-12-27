import type { Link, PhrasingContent, Root, Text } from "mdast";
import { visit } from "unist-util-visit";
import { parseWikilinkInner } from "@/lib/paths";

const WIKILINK_PATTERN = /\[\[([^[\]\n]+?)\]\]/g;

/**
 * Turns Obsidian wikilinks (`[[Note]]`, `[[Note|Alias]]`, `[[Note#Heading]]`,
 * `[[folder/Note#Heading|Alias]]`) inside text nodes into link nodes with a
 * `wikilink:` URL. The React renderer intercepts those anchors and opens the
 * target note in a tab.
 */
export default function remarkWikilinks() {
  return (tree: Root) => {
    visit(tree, "text", (node: Text, index, parent) => {
      if (!parent || index === undefined) return;
      // Only rewrite phrasing content; never touch code, existing links, or HTML.
      if (parent.type === "link" || parent.type === "linkReference") {
        return;
      }
      const value = node.value;
      if (typeof value !== "string" || !value.includes("[[")) return;

      const replacement: PhrasingContent[] = [];
      let cursor = 0;
      WIKILINK_PATTERN.lastIndex = 0;
      let match: RegExpExecArray | null;

      while ((match = WIKILINK_PATTERN.exec(value)) !== null) {
        const inner = match[1];
        if (!inner || !inner.trim()) continue;
        const start = match.index;
        if (start > cursor) {
          replacement.push({ type: "text", value: value.slice(cursor, start) });
        }
        const parsed = parseWikilinkInner(inner);
        const link: Link = {
          type: "link",
          url: `wikilink:${encodeURIComponent(inner)}`,
          title: null,
          children: [{ type: "text", value: parsed.display }],
        };
        replacement.push(link);
        cursor = start + match[0].length;
      }

      if (replacement.length === 0) return;
      if (cursor < value.length) {
        replacement.push({ type: "text", value: value.slice(cursor) });
      }

      const siblings = parent.children as PhrasingContent[];
      siblings.splice(index, 1, ...replacement);
      // Skip over the nodes we just inserted.
      return index + replacement.length;
    });
  };
}
