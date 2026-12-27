/**
 * Locate fenced ` ```mdenc ` blocks in Markdown editor text. Used by the editor
 * bridge to decrypt a snippet in place and to know whether the lock toggle
 * should act as "Decrypt" (or "Encrypt" for a plain selection).
 */

export interface MdencBlock {
  /** Offset of the first character of the opening fence line. */
  from: number;
  /** Offset just past the closing fence line (or end of document). */
  to: number;
  /** Raw body between the fences, trimmed. Ciphertext payload JSON. */
  payload: string;
}

interface OpenFence {
  start: number;
  bodyStart: number;
  char: "`" | "~";
  length: number;
}

const OPENING_MDENc_FENCE = /^ {0,3}(`{3,}|~{3,})[ \t]*mdenc[ \t]*$/i;

function closingFencePattern(char: "`" | "~", length: number): RegExp {
  return new RegExp(`^ {0,3}${char === "`" ? "`" : "~"}{${length},}[ \\t]*$`);
}

/**
 * Return the `mdenc` fenced block whose range contains `position` (a cursor
 * offset or the start of a selection). Returns null when outside any block.
 */
export function findMdencBlockAt(text: string, position: number): MdencBlock | null {
  if (!text) return null;
  const pos = Math.min(Math.max(position, 0), text.length);
  const lines = text.split("\n");
  let offset = 0;
  let open: OpenFence | null = null;

  for (const rawLine of lines) {
    const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
    const lineStart = offset;
    const lineEnd = lineStart + line.length;

    if (open === null) {
      const match = OPENING_MDENc_FENCE.exec(line);
      const fence = match?.[1];
      if (fence) {
        open = {
          start: lineStart,
          bodyStart: Math.min(offset + rawLine.length + 1, text.length),
          char: fence.charAt(0) === "~" ? "~" : "`",
          length: fence.length,
        };
      }
    } else if (closingFencePattern(open.char, open.length).test(line)) {
      if (pos >= open.start && pos <= lineEnd) {
        return {
          from: open.start,
          to: lineEnd,
          payload: text.slice(open.bodyStart, lineStart).trim(),
        };
      }
      open = null;
    }

    offset += rawLine.length + 1;
  }

  if (open !== null && pos >= open.start && pos <= text.length) {
    return {
      from: open.start,
      to: text.length,
      payload: text.slice(open.bodyStart).trim(),
    };
  }

  return null;
}
