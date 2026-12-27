import type { Root } from "hast";
import { visit } from "unist-util-visit";

/**
 * Assigns a stable, document-order `data-heading-index` to every rendered
 * h1–h6 so outline clicks can locate the matching preview heading without
 * relying on global (and duplicate-prone) DOM ids across tabs.
 */
export default function rehypeHeadingIds() {
  return (tree: Root) => {
    let index = 0;
    visit(tree, "element", (node) => {
      if (/^h[1-6]$/.test(node.tagName)) {
        node.properties = {
          ...node.properties,
          "data-heading-index": String(index),
        };
        index += 1;
      }
    });
  };
}
