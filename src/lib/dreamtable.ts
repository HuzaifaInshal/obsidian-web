import { parse as parseYaml } from "yaml";

/**
 * Read-only parser/model for Obsidian's **Dream Table** plugin code blocks
 * (` ```dreamtable ... ``` `).
 *
 * The plugin serializes a table as a small YAML block:
 *
 *   rows:
 *     - [Region, Units]
 *     - [North, 1240]
 *   header: 1
 *   merges: [A1:B1]
 *   styles:
 *     - { range: A1:B1, bg: "#1e3a8a", fg: "#ffffff", bold: true }
 *
 * We parse and validate that format so the web app can render the table
 * read-only with the same layout (merges, colors, alignment, widths, frozen
 * areas, collapse, cell markdown) without needing Obsidian's plugin runtime.
 *
 * This mirrors the plugin's format v1 validation closely; invalid blocks show
 * a readable error list instead of a broken note.
 */

export const DREAMTABLE_VERSION = 1;
export const DREAMTABLE_MIN_COLUMN_WIDTH = 20;
export const DREAMTABLE_MAX_COLUMN_WIDTH = 5000;
export const DREAMTABLE_MIN_TABLE_SIZE = 50;
export const DREAMTABLE_MAX_TABLE_SIZE = 10000;
export const DREAMTABLE_MIN_PADDING = 0;
export const DREAMTABLE_MAX_PADDING = 100;
export const DREAMTABLE_MIN_LINE_HEIGHT = 0.5;
export const DREAMTABLE_MAX_LINE_HEIGHT = 5;
export const DREAMTABLE_MIN_FONT_SIZE = 6;
export const DREAMTABLE_MAX_FONT_SIZE = 96;
export const DREAMTABLE_MAX_FONT_FAMILY_LENGTH = 200;
export const DREAMTABLE_MIN_BORDER_WIDTH = 0;
export const DREAMTABLE_MAX_BORDER_WIDTH = 20;

export const DREAMTABLE_BORDER_STYLES = ["solid", "dashed", "dotted", "double", "none"] as const;
export type DreamTableBorderStyle = (typeof DREAMTABLE_BORDER_STYLES)[number];

export const DREAMTABLE_SCRIPTS = ["sub", "sup"] as const;
export type DreamTableScript = (typeof DREAMTABLE_SCRIPTS)[number];

export const DREAMTABLE_ALIGN_VALUES = ["left", "center", "right"] as const;
export type DreamTableAlign = (typeof DREAMTABLE_ALIGN_VALUES)[number];

export const DREAMTABLE_VALIGN_VALUES = ["top", "middle", "bottom"] as const;
export type DreamTableValign = (typeof DREAMTABLE_VALIGN_VALUES)[number];

export interface DreamTableRange {
  top: number;
  left: number;
  bottom: number;
  right: number;
}

export interface DreamTableBorder {
  color?: string;
  width?: number;
  style?: DreamTableBorderStyle;
}

export interface DreamTableCellStyle {
  bg?: string | null;
  fg?: string | null;
  bold?: boolean | null;
  italic?: boolean | null;
  align?: DreamTableAlign | null;
  valign?: DreamTableValign | null;
  padding?: number | null;
  borderColor?: string | null;
  borderWidth?: number | null;
  borderStyle?: DreamTableBorderStyle | null;
  lineHeight?: number | null;
  fontSize?: number | null;
  fontFamily?: string | null;
  script?: DreamTableScript | null;
}

export type DreamTableResolvedStyle = {
  [K in keyof DreamTableCellStyle]?: Exclude<DreamTableCellStyle[K], null>;
};

export interface DreamTableStyleRule {
  range: DreamTableRange;
  style: DreamTableCellStyle;
}

export interface DreamTableModel {
  rows: string[][];
  rowCount: number;
  colCount: number;
  merges: DreamTableRange[];
  styles: DreamTableStyleRule[];
  widths: (number | null)[];
  padding: number | null;
  border: DreamTableBorder;
  lineHeight: number | null;
  fontSize: number | null;
  fontFamily: string | null;
  header: number;
  collapsed: boolean;
  freezeRows: number;
  freezeCols: number;
  maxHeight: number | null;
  maxWidth: number | null;
}

export type DreamTableParseResult =
  | { ok: true; table: DreamTableModel }
  | { ok: false; errors: string[] };

const STYLE_KEYS = [
  "bg",
  "fg",
  "bold",
  "italic",
  "align",
  "valign",
  "padding",
  "borderColor",
  "borderWidth",
  "borderStyle",
  "lineHeight",
  "fontSize",
  "fontFamily",
  "script",
] as const;

type StyleKey = (typeof STYLE_KEYS)[number];

const KNOWN_TOP_LEVEL_KEYS = new Set([
  "version",
  "rows",
  "merges",
  "styles",
  "widths",
  "padding",
  "border",
  "lineHeight",
  "fontSize",
  "fontFamily",
  "header",
  "collapsed",
  "freezeRows",
  "freezeCols",
  "maxHeight",
  "maxWidth",
]);

/** Defensive caps so a huge malformed block cannot freeze the page. */
const MAX_RENDER_ROWS = 2000;
const MAX_RENDER_COLS = 200;

const COLOR_PATTERNS = [
  /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i,
  /^[a-z]+$/i,
  /^var\(--[a-z0-9_-]+\)$/i,
  /^(?:rgb|rgba|hsl|hsla)\([0-9.,%\s/a-z]+\)$/i,
  /^rgba?\(var\(--[a-z0-9_-]+\)\s*,\s*(?:0|1|0?\.[0-9]+)\s*\)$/i,
];

const FONT_NAME_PATTERNS = [
  /^"[^"\\]+"$/,
  /^'[^'\\]+'$/,
  /^[a-z_-][a-z0-9 _-]*$/i,
  /^var\(--[a-z0-9_-]+\)$/i,
];

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isValidColor(value: unknown): value is string {
  return typeof value === "string" && COLOR_PATTERNS.some((pattern) => pattern.test(value));
}

function isValidFontFamily(value: unknown): value is string {
  if (typeof value !== "string" || value.length > DREAMTABLE_MAX_FONT_FAMILY_LENGTH) return false;
  const names = value.split(",").map((name) => name.trim());
  return names.every((name) => FONT_NAME_PATTERNS.some((pattern) => pattern.test(name)));
}

function isValidPadding(value: unknown): value is number {
  return (
    Number.isInteger(value) &&
    (value as number) >= DREAMTABLE_MIN_PADDING &&
    (value as number) <= DREAMTABLE_MAX_PADDING
  );
}

function isValidLineHeight(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= DREAMTABLE_MIN_LINE_HEIGHT &&
    value <= DREAMTABLE_MAX_LINE_HEIGHT
  );
}

function isValidFontSize(value: unknown): value is number {
  return (
    Number.isInteger(value) &&
    (value as number) >= DREAMTABLE_MIN_FONT_SIZE &&
    (value as number) <= DREAMTABLE_MAX_FONT_SIZE
  );
}

function isValidBorderWidth(value: unknown): value is number {
  return (
    Number.isInteger(value) &&
    (value as number) >= DREAMTABLE_MIN_BORDER_WIDTH &&
    (value as number) <= DREAMTABLE_MAX_BORDER_WIDTH
  );
}

function isBorderStyle(value: unknown): value is DreamTableBorderStyle {
  return typeof value === "string" && (DREAMTABLE_BORDER_STYLES as readonly string[]).includes(value);
}

function isValidTableSize(value: unknown): value is number {
  return (
    Number.isInteger(value) &&
    (value as number) >= DREAMTABLE_MIN_TABLE_SIZE &&
    (value as number) <= DREAMTABLE_MAX_TABLE_SIZE
  );
}

/** Parse "B3" into zero-based `{ row, col }`, or null when invalid. */
export function parseDreamTableCellRef(
  value: string,
): { row: number; col: number } | null {
  const match = /^([A-Z]+)([1-9][0-9]*)$/i.exec(value.trim());
  if (!match) return null;
  const letters = (match[1] ?? "").toUpperCase();
  const rowNumber = Number(match[2]);
  let col = 0;
  for (const ch of letters) {
    col = col * 26 + (ch.charCodeAt(0) - 64);
  }
  if (!Number.isSafeInteger(rowNumber) || !Number.isSafeInteger(col)) return null;
  return { row: rowNumber - 1, col: col - 1 };
}

/** Parse "A1:D2" (or a single cell "B3") into a normalized rectangle. */
export function parseDreamTableRange(text: string): DreamTableRange | null {
  const parts = text.trim().split(":");
  if (parts.length === 0 || parts.length > 2) return null;
  const first = parseDreamTableCellRef(parts[0] ?? "");
  if (!first) return null;
  const second = parts.length === 2 ? parseDreamTableCellRef(parts[1] ?? "") : first;
  if (!second) return null;
  return {
    top: Math.min(first.row, second.row),
    left: Math.min(first.col, second.col),
    bottom: Math.max(first.row, second.row),
    right: Math.max(first.col, second.col),
  };
}

function rangeContainsCell(range: DreamTableRange, row: number, col: number): boolean {
  return row >= range.top && row <= range.bottom && col >= range.left && col <= range.right;
}

function rangesIntersect(a: DreamTableRange, b: DreamTableRange): boolean {
  return !(a.bottom < b.top || b.bottom < a.top || a.right < b.left || b.right < a.left);
}

function isSingleCellRange(range: DreamTableRange): boolean {
  return range.top === range.bottom && range.left === range.right;
}

function mergeCrossesHeader(merge: DreamTableRange, header: number): boolean {
  return merge.top < header && merge.bottom >= header;
}

function checkVersion(version: unknown, errors: string[]): void {
  if (version === undefined) return;
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1) {
    errors.push("`version` must be a positive integer.");
  } else if (version > DREAMTABLE_VERSION) {
    errors.push(
      `Table uses format version ${version}, but this renderer supports up to ${DREAMTABLE_VERSION}.`,
    );
  }
}

function parseRows(value: unknown, errors: string[]): string[][] {
  if (value === undefined || value === null) {
    errors.push("Missing `rows` list.");
    return [];
  }
  if (!Array.isArray(value)) {
    errors.push("`rows` must be a list of rows.");
    return [];
  }
  if (value.length > MAX_RENDER_ROWS) {
    errors.push(`Table has too many rows to display (${value.length}; maximum ${MAX_RENDER_ROWS}).`);
    return [];
  }
  return value.map((row, r) => {
    if (!Array.isArray(row)) {
      errors.push(`rows[${r}] must be a list of cells.`);
      return [];
    }
    if (row.length > MAX_RENDER_COLS) {
      errors.push(
        `rows[${r}] has too many columns to display (${row.length}; maximum ${MAX_RENDER_COLS}).`,
      );
      return [];
    }
    return row.map((cell, c) => {
      // YAML turns unquoted numbers/booleans into primitives and empty cells into null.
      if (cell === null || cell === undefined) return "";
      if (typeof cell === "string") return cell;
      if (typeof cell === "number" || typeof cell === "boolean") return String(cell);
      errors.push(`rows[${r}][${c}] must be text, a number, or empty.`);
      return "";
    });
  });
}

function parseRangeField(value: unknown, path: string, errors: string[]): DreamTableRange | null {
  if (typeof value !== "string") {
    errors.push(`${path} must be a range like "A1:B2".`);
    return null;
  }
  const range = parseDreamTableRange(value);
  if (!range) {
    errors.push(`${path} has an invalid range "${value}".`);
    return null;
  }
  return range;
}

function parseMerges(
  value: unknown,
  rowCount: number,
  colCount: number,
  errors: string[],
): DreamTableRange[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) {
    errors.push("`merges` must be a list of ranges.");
    return [];
  }
  const merges: DreamTableRange[] = [];
  value.forEach((item, i) => {
    const path = `merges[${i}]`;
    const range = parseRangeField(item, path, errors);
    if (!range) return;
    if (isSingleCellRange(range)) {
      errors.push(`${path} "${String(item)}" must span more than one cell.`);
      return;
    }
    if (range.bottom >= rowCount || range.right >= colCount) {
      errors.push(`${path} "${String(item)}" is outside the table.`);
      return;
    }
    const overlap = merges.find((other) => rangesIntersect(other, range));
    if (overlap) {
      errors.push(`${path} "${String(item)}" overlaps another merge.`);
      return;
    }
    merges.push(range);
  });
  return merges;
}

function parseHeader(
  value: unknown,
  rowCount: number,
  merges: DreamTableRange[],
  errors: string[],
): number {
  if (value === undefined || value === null) return 0;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    errors.push("`header` must be the number of header rows, e.g. 1.");
    return 0;
  }
  if (value > rowCount) {
    errors.push(`\`header\` is ${value} but the table has only ${rowCount} rows.`);
    return 0;
  }
  if (merges.some((merge) => mergeCrossesHeader(merge, value))) {
    errors.push("A merge cannot cross the end of the header.");
    return 0;
  }
  return value;
}

function parseCollapsed(value: unknown, header: number, errors: string[]): boolean {
  if (value === undefined || value === null) return false;
  if (typeof value !== "boolean") {
    errors.push("`collapsed` must be true or false.");
    return false;
  }
  if (value && header === 0) {
    errors.push("`collapsed` needs a `header` to collapse from.");
    return false;
  }
  return value;
}

function parseFreeze(
  value: unknown,
  key: string,
  what: string,
  count: number,
  errors: string[],
): number {
  if (value === undefined || value === null) return 0;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    errors.push(`\`${key}\` must be the number of ${what} to freeze, e.g. 1.`);
    return 0;
  }
  if (value > count) {
    errors.push(`\`${key}\` is ${value} but the table has only ${count} ${what}.`);
    return 0;
  }
  return value;
}

function parseTableSize(value: unknown, key: string, errors: string[]): number | null {
  if (value === undefined || value === null) return null;
  if (isValidTableSize(value)) return value;
  errors.push(
    `\`${key}\` must be a whole number of pixels from ${DREAMTABLE_MIN_TABLE_SIZE} to ${DREAMTABLE_MAX_TABLE_SIZE}.`,
  );
  return null;
}

function parseWidths(value: unknown, colCount: number, errors: string[]): (number | null)[] {
  const widths: (number | null)[] = Array<number | null>(colCount).fill(null);
  if (value === undefined || value === null) return widths;
  if (!Array.isArray(value)) {
    errors.push("`widths` must be a list of column widths.");
    return widths;
  }
  if (value.length > colCount) {
    errors.push(`\`widths\` has ${value.length} entries but the table has only ${colCount} columns.`);
    return widths;
  }
  value.forEach((width, i) => {
    if (width === null || width === undefined) return;
    if (
      typeof width !== "number" ||
      !Number.isFinite(width) ||
      width < DREAMTABLE_MIN_COLUMN_WIDTH ||
      width > DREAMTABLE_MAX_COLUMN_WIDTH
    ) {
      errors.push(
        `widths[${i}] must be a number from ${DREAMTABLE_MIN_COLUMN_WIDTH} to ${DREAMTABLE_MAX_COLUMN_WIDTH}, or null for automatic.`,
      );
      return;
    }
    widths[i] = Math.round(width);
  });
  return widths;
}

function parseBorder(value: unknown, errors: string[]): DreamTableBorder {
  if (value === undefined || value === null) return {};
  if (!isPlainObject(value)) {
    errors.push(
      '`border` must be an object like { color: "#888888", width: 1, style: "solid" }.',
    );
    return {};
  }
  const border: DreamTableBorder = {};
  for (const [key, prop] of Object.entries(value)) {
    if (prop === null || prop === undefined) continue;
    if (key === "color") {
      if (isValidColor(prop)) border.color = prop;
      else errors.push('border.color must be a color like "#ff0000", "red", or "var(--color-red)".');
    } else if (key === "width") {
      if (isValidBorderWidth(prop)) border.width = prop;
      else {
        errors.push(
          `border.width must be a whole number of pixels from ${DREAMTABLE_MIN_BORDER_WIDTH} to ${DREAMTABLE_MAX_BORDER_WIDTH}.`,
        );
      }
    } else if (key === "style") {
      if (isBorderStyle(prop)) border.style = prop;
      else errors.push(`border.style must be one of ${DREAMTABLE_BORDER_STYLES.join(", ")}.`);
    } else {
      errors.push(`border has unknown field \`${key}\`; use color, width, or style.`);
    }
  }
  return border;
}

function validateStyleValue(
  key: StyleKey,
  value: unknown,
): { ok: true; value: unknown } | { ok: false; error: string } {
  if (value === null) return { ok: true, value: null };
  switch (key) {
    case "bg":
    case "fg":
    case "borderColor":
      return isValidColor(value)
        ? { ok: true, value }
        : { ok: false, error: 'must be a color like "#ff0000", "red", or "var(--color-red)".' };
    case "borderWidth":
      return isValidBorderWidth(value)
        ? { ok: true, value }
        : {
            ok: false,
            error: `must be a whole number of pixels from ${DREAMTABLE_MIN_BORDER_WIDTH} to ${DREAMTABLE_MAX_BORDER_WIDTH}.`,
          };
    case "borderStyle":
      return isBorderStyle(value)
        ? { ok: true, value }
        : { ok: false, error: `must be one of ${DREAMTABLE_BORDER_STYLES.join(", ")}.` };
    case "bold":
    case "italic":
      return typeof value === "boolean"
        ? { ok: true, value }
        : { ok: false, error: "must be true or false." };
    case "align":
      return typeof value === "string" &&
        (DREAMTABLE_ALIGN_VALUES as readonly string[]).includes(value)
        ? { ok: true, value }
        : { ok: false, error: `must be one of ${DREAMTABLE_ALIGN_VALUES.join(", ")}.` };
    case "valign":
      return typeof value === "string" &&
        (DREAMTABLE_VALIGN_VALUES as readonly string[]).includes(value)
        ? { ok: true, value }
        : { ok: false, error: `must be one of ${DREAMTABLE_VALIGN_VALUES.join(", ")}.` };
    case "padding":
      return isValidPadding(value)
        ? { ok: true, value }
        : {
            ok: false,
            error: `must be a whole number of pixels from ${DREAMTABLE_MIN_PADDING} to ${DREAMTABLE_MAX_PADDING}.`,
          };
    case "lineHeight":
      return isValidLineHeight(value)
        ? { ok: true, value: Math.round(value * 100) / 100 }
        : {
            ok: false,
            error: `must be a number from ${DREAMTABLE_MIN_LINE_HEIGHT} to ${DREAMTABLE_MAX_LINE_HEIGHT}, e.g. 1.5.`,
          };
    case "fontSize":
      return isValidFontSize(value)
        ? { ok: true, value }
        : {
            ok: false,
            error: `must be a whole number of pixels from ${DREAMTABLE_MIN_FONT_SIZE} to ${DREAMTABLE_MAX_FONT_SIZE}.`,
          };
    case "fontFamily":
      return isValidFontFamily(value)
        ? { ok: true, value: value.trim() }
        : {
            ok: false,
            error:
              'must be a font name or a comma-separated list, e.g. "Georgia, serif" or "var(--font-monospace)".',
          };
    case "script":
      return typeof value === "string" &&
        (DREAMTABLE_SCRIPTS as readonly string[]).includes(value)
        ? { ok: true, value }
        : { ok: false, error: `must be one of ${DREAMTABLE_SCRIPTS.join(", ")}.` };
  }
}

function parseStyles(value: unknown, errors: string[]): DreamTableStyleRule[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) {
    errors.push("`styles` must be a list of style rules.");
    return [];
  }
  const rules: DreamTableStyleRule[] = [];
  value.forEach((item, i) => {
    const path = `styles[${i}]`;
    if (!isPlainObject(item)) {
      errors.push(`${path} must be an object with a \`range\` field.`);
      return;
    }
    const range = parseRangeField(item.range, `${path}.range`, errors);
    const style: Record<string, unknown> = {};
    let valid = range !== null;
    for (const [key, prop] of Object.entries(item)) {
      if (key === "range") continue;
      if (!(STYLE_KEYS as readonly string[]).includes(key)) {
        errors.push(`${path} has unknown style \`${key}\`.`);
        valid = false;
        continue;
      }
      const result = validateStyleValue(key as StyleKey, prop);
      if (!result.ok) {
        errors.push(`${path}.${key} ${result.error}`);
        valid = false;
        continue;
      }
      style[key] = result.value;
    }
    if (valid && range) {
      rules.push({ range, style: style as DreamTableCellStyle });
    }
  });
  return rules;
}

/** Parse a raw `dreamtable` code block into a validated read-only table model. */
export function parseDreamTable(source: string): DreamTableParseResult {
  let input: unknown;
  try {
    input = parseYaml(source);
  } catch (error) {
    const message = error instanceof Error ? error.message.split("\n")[0] : "invalid YAML";
    return { ok: false, errors: [`Could not parse the Dream Table block: ${message}`] };
  }

  if (!isPlainObject(input)) {
    return { ok: false, errors: ["Table must be an object with a `rows` field."] };
  }

  const errors: string[] = [];
  for (const key of Object.keys(input)) {
    if (!KNOWN_TOP_LEVEL_KEYS.has(key)) {
      errors.push(`Unknown field \`${key}\`.`);
    }
  }

  checkVersion(input.version, errors);
  const rows = parseRows(input.rows, errors);
  const rowCount = rows.length;
  const colCount = rows.reduce((max, row) => Math.max(max, row.length), 0);

  if (rowCount === 0 || colCount === 0) {
    if (errors.length === 0) errors.push("Table needs at least one row and one column.");
    return { ok: false, errors };
  }
  for (const row of rows) {
    while (row.length < colCount) row.push("");
  }

  const merges = parseMerges(input.merges, rowCount, colCount, errors);
  const styles = parseStyles(input.styles, errors);
  const widths = parseWidths(input.widths, colCount, errors);

  let padding: number | null = null;
  if (input.padding !== undefined && input.padding !== null) {
    if (isValidPadding(input.padding)) padding = input.padding;
    else {
      errors.push(
        `\`padding\` must be a whole number of pixels from ${DREAMTABLE_MIN_PADDING} to ${DREAMTABLE_MAX_PADDING}.`,
      );
    }
  }

  const border = parseBorder(input.border, errors);

  let lineHeight: number | null = null;
  if (input.lineHeight !== undefined && input.lineHeight !== null) {
    if (isValidLineHeight(input.lineHeight)) {
      lineHeight = Math.round(input.lineHeight * 100) / 100;
    } else {
      errors.push(
        `\`lineHeight\` must be a number from ${DREAMTABLE_MIN_LINE_HEIGHT} to ${DREAMTABLE_MAX_LINE_HEIGHT}, e.g. 1.5.`,
      );
    }
  }

  let fontSize: number | null = null;
  if (input.fontSize !== undefined && input.fontSize !== null) {
    if (isValidFontSize(input.fontSize)) fontSize = input.fontSize;
    else {
      errors.push(
        `\`fontSize\` must be a whole number of pixels from ${DREAMTABLE_MIN_FONT_SIZE} to ${DREAMTABLE_MAX_FONT_SIZE}.`,
      );
    }
  }

  let fontFamily: string | null = null;
  if (input.fontFamily !== undefined && input.fontFamily !== null) {
    if (isValidFontFamily(input.fontFamily)) fontFamily = input.fontFamily.trim();
    else {
      errors.push(
        '`fontFamily` must be a font name or a comma-separated list, e.g. "Georgia, serif" or "var(--font-monospace)".',
      );
    }
  }

  const header = parseHeader(input.header, rowCount, merges, errors);
  const collapsed = parseCollapsed(input.collapsed, header, errors);
  const freezeRows = parseFreeze(input.freezeRows, "freezeRows", "rows", rowCount, errors);
  const freezeCols = parseFreeze(input.freezeCols, "freezeCols", "columns", colCount, errors);
  const maxHeight = parseTableSize(input.maxHeight, "maxHeight", errors);
  const maxWidth = parseTableSize(input.maxWidth, "maxWidth", errors);

  if (errors.length > 0) return { ok: false, errors };

  return {
    ok: true,
    table: {
      rows,
      rowCount,
      colCount,
      merges,
      styles,
      widths,
      padding,
      border,
      lineHeight,
      fontSize,
      fontFamily,
      header,
      collapsed,
      freezeRows,
      freezeCols,
      maxHeight,
      maxWidth,
    },
  };
}

/** The merge rectangle covering a cell, if any. */
export function dreamTableMergeAt(
  table: DreamTableModel,
  row: number,
  col: number,
): DreamTableRange | undefined {
  return table.merges.find((merge) => rangeContainsCell(merge, row, col));
}

/** Resolve ordered style rules for a cell (later rules win, null resets). */
export function resolveDreamTableStyle(
  table: DreamTableModel,
  row: number,
  col: number,
): DreamTableResolvedStyle {
  const resolved: Record<string, unknown> = {};
  for (const rule of table.styles) {
    if (!rangeContainsCell(rule.range, row, col)) continue;
    for (const [key, value] of Object.entries(rule.style)) {
      if (value === null) delete resolved[key];
      else if (value !== undefined) resolved[key] = value;
    }
  }
  return resolved as DreamTableResolvedStyle;
}

/** Effective border of a cell: cell style properties override the table border. */
export function resolveDreamTableBorder(
  table: DreamTableModel,
  style: DreamTableResolvedStyle,
): DreamTableBorder {
  const border: DreamTableBorder = {};
  const color = style.borderColor ?? table.border.color;
  const width = style.borderWidth ?? table.border.width;
  const borderStyle = style.borderStyle ?? table.border.style;
  if (color !== undefined) border.color = color;
  if (width !== undefined) border.width = width;
  if (borderStyle !== undefined) border.style = borderStyle;
  return border;
}
