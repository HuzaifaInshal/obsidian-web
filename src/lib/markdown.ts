import type { OutlineItem, TagCount } from "@/types/vault";
import { parseWikilinkInner } from "@/lib/paths";

/** Count words (letters/numbers with optional internal apostrophes or hyphens). */
export function countWords(text: string): number {
  if (!text) return 0;
  const matches = text.match(/[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu);
  return matches ? matches.length : 0;
}

/** Count user-perceived characters (Unicode code points). */
export function countCharacters(text: string): number {
  if (!text) return 0;
  return Array.from(text).length;
}

/** Blank out fenced code blocks while keeping newlines, for lightweight analysis. */
export function stripFencedCode(content: string): string {
  const lines = content.replace(/\r\n?/g, "\n").split("\n");
  const output: string[] = [];
  let fence: { char: string; length: number } | null = null;
  for (const line of lines) {
    if (!fence) {
      const opening = /^ {0,3}(`{3,}|~{3,})/.exec(line);
      const seq = opening?.[1];
      if (seq) {
        fence = { char: seq.charAt(0), length: seq.length };
        output.push("");
        continue;
      }
      output.push(line);
    } else {
      const closing = new RegExp(`^ {0,3}${fence.char === "`" ? "`" : "~"}{${fence.length},}[ \\t]*$`);
      if (closing.test(line)) {
        fence = null;
      }
      output.push("");
    }
  }
  return output.join("\n");
}

function stripInlineMarkdown(text: string): string {
  let result = text;
  // Wikilinks: [[Target#Heading|Alias]] → Alias (or Target › Heading)
  result = result.replace(/\[\[([^[\]\n]+?)\]\]/g, (_match, inner: string) => {
    const parsed = parseWikilinkInner(inner);
    return parsed.alias || (parsed.target && parsed.heading ? `${parsed.target} › ${parsed.heading}` : parsed.target || parsed.heading);
  });
  // Images and links
  result = result.replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1");
  result = result.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
  // Inline code
  result = result.replace(/`+([^`]*)`+/g, "$1");
  // Emphasis / strikethrough
  result = result.replace(/(\*\*|__)(.*?)\1/g, "$2");
  result = result.replace(/(\*|_)(.*?)\1/g, "$2");
  result = result.replace(/~~(.*?)~~/g, "$1");
  // Inline HTML and common entities
  result = result.replace(/<[^>]+>/g, "");
  result = result
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ");
  return result.replace(/\s+/g, " ").trim();
}

/**
 * Extract ATX headings (H1–H6) outside code fences, including headings inside
 * blockquotes/callouts. `index` matches the `data-heading-index` assigned by
 * the rehype heading plugin in the preview, so outline clicks can scroll to the
 * exact rendered heading.
 */
export function extractOutline(content: string): OutlineItem[] {
  if (!content) return [];
  const lines = content.replace(/\r\n?/g, "\n").split("\n");
  const items: OutlineItem[] = [];
  let fence: { char: string; length: number } | null = null;
  let headingIndex = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i] ?? "";
    // Strip up to 8 nested blockquote markers so `> ## Heading` counts too.
    let line = rawLine;
    for (let depth = 0; depth < 8; depth += 1) {
      const quote = /^ {0,3}> ?/.exec(line);
      if (!quote) break;
      line = line.slice(quote[0].length);
    }

    if (fence) {
      const closing = new RegExp(
        `^ {0,3}${fence.char === "`" ? "`" : "~"}{${fence.length},}[ \\t]*$`,
      );
      if (closing.test(line)) fence = null;
      continue;
    }
    const opening = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    const seq = opening?.[1];
    if (seq) {
      fence = { char: seq.charAt(0), length: seq.length };
      continue;
    }

    const match = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?[ \t]*$/.exec(line);
    if (!match) continue;
    const hashes = match[1] ?? "#";
    let text = (match[2] ?? "").trim();
    // Optional closing sequence of #s (must be preceded by whitespace).
    text = text.replace(/[ \t]+#+[ \t]*$/, "").trim();
    const cleaned = stripInlineMarkdown(text);
    items.push({
      index: headingIndex,
      level: hashes.length,
      text: cleaned || "Untitled heading",
      line: i + 1,
    });
    headingIndex += 1;
  }
  return items;
}

/**
 * Extract Obsidian-style `#tags` outside code fences/inline code. Pure numeric
 * references (`#123`) and HTML entities (`&#39;`) are ignored.
 */
export function extractTags(content: string): TagCount[] {
  if (!content) return [];
  const withoutFences = stripFencedCode(content);
  const withoutInline = withoutFences.replace(/(`+)([^`\n]*?)\1/g, " ");
  const counts = new Map<string, number>();
  const pattern = /(^|[^\p{L}\p{N}_/&#])#([\p{L}\p{N}_/-]+)/gu;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(withoutInline)) !== null) {
    const rawTag = match[2] ?? "";
    const tag = rawTag.replace(/[/-]+$/g, "");
    if (!tag) continue;
    // Obsidian requires tags to contain at least one non-numeric character.
    if (!/\p{L}/u.test(tag)) continue;
    counts.set(tag, (counts.get(tag) ?? 0) + 1);
  }
  return Array.from(counts.entries()).map(([tag, count]) => ({ tag, count }));
}
