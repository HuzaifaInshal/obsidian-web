/**
 * Excel Lite (Obsidian Desktop plugin `excel-lite`) format support.
 *
 * Excel Lite stores Univer workbooks as a JSON payload inside a `sheet` fenced
 * code block, normally with `excel-lite: parsed` frontmatter:
 *
 *   ---
 *   excel-lite: parsed
 *   ---
 *
 *   ```sheet
 *   { "id": "...", "sheetOrder": [...], "sheets": {...}, "styles": {...} }
 *   ```
 *
 * These helpers parse, validate, edit and re-serialize that format while
 * keeping every unknown Univer field intact so the desktop plugin can keep
 * opening the same files after web edits.
 */
import {
  evaluateFormula,
  type FormulaContext,
  type FormulaScalar,
} from "@/lib/excellite-formula";
import { formatCellValue } from "@/lib/excellite-format";

export interface ExcelLiteColor {
  rgb?: string | null;
  th?: number;
  [key: string]: unknown;
}

export interface ExcelLiteBorderSide {
  s?: number;
  cl?: ExcelLiteColor | null;
  [key: string]: unknown;
}

export interface ExcelLiteBorders {
  t?: ExcelLiteBorderSide | null;
  r?: ExcelLiteBorderSide | null;
  b?: ExcelLiteBorderSide | null;
  l?: ExcelLiteBorderSide | null;
  [key: string]: unknown;
}

export interface ExcelLiteStyle {
  ff?: string | null;
  fs?: number;
  it?: number;
  bl?: number;
  ul?: { s?: number; c?: number; cl?: ExcelLiteColor | null } | number | null;
  st?: { s?: number } | number | null;
  bg?: ExcelLiteColor | null;
  cl?: ExcelLiteColor | null;
  bd?: ExcelLiteBorders | null;
  ht?: number | null;
  vt?: number | null;
  tb?: number | null;
  n?: { pattern?: string } | null;
  [key: string]: unknown;
}

export interface ExcelLiteCell {
  v?: string | number | boolean | null;
  t?: number | null;
  f?: string | null;
  s?: string | ExcelLiteStyle | null;
  /** Some Excel Lite versions store number format directly on the cell. */
  n?: { pattern?: string } | null;
  p?: { body?: { dataStream?: string } } | null;
  [key: string]: unknown;
}

export interface ExcelLiteRowData {
  h?: number;
  hd?: number;
  s?: string | ExcelLiteStyle | null;
  [key: string]: unknown;
}

export interface ExcelLiteColumnData {
  w?: number;
  hd?: number;
  s?: string | ExcelLiteStyle | null;
  [key: string]: unknown;
}

export interface ExcelLiteMerge {
  startRow: number;
  startColumn: number;
  endRow: number;
  endColumn: number;
  [key: string]: unknown;
}

export interface ExcelLiteFreeze {
  xSplit?: number;
  ySplit?: number;
  startRow?: number;
  startColumn?: number;
  [key: string]: unknown;
}

export interface ExcelLiteSheet {
  id?: string;
  name?: string;
  tabColor?: string;
  hidden?: number;
  freeze?: ExcelLiteFreeze;
  rowCount?: number;
  columnCount?: number;
  cellData?: Record<string, Record<string, ExcelLiteCell>>;
  rowData?: Record<string, ExcelLiteRowData> | ExcelLiteRowData[];
  columnData?: Record<string, ExcelLiteColumnData> | ExcelLiteColumnData[];
  mergeData?: ExcelLiteMerge[];
  defaultRowHeight?: number;
  defaultColumnWidth?: number;
  zoomRatio?: number;
  showGridlines?: number;
  rowHeader?: { width?: number; hidden?: number };
  columnHeader?: { height?: number; hidden?: number };
  rightToLeft?: number;
  [key: string]: unknown;
}

export interface ExcelLiteWorkbook {
  id?: string;
  name?: string;
  appVersion?: string;
  locale?: string;
  sheetOrder?: string[];
  sheets?: Record<string, ExcelLiteSheet>;
  styles?: Record<string, ExcelLiteStyle | null>;
  [key: string]: unknown;
}

export const EXCEL_LITE_FRONTMATTER_KEYS = [
  "excel-lite",
  "excel-pro-plugin",
  "obsidian-excel",
] as const;

const FRONTMATTER_RE = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;
const SHEET_FENCE_RE = /```sheet[ \t]*\r?\n([\s\S]*?)```/;

export function excelLiteFrontmatterKey(frontmatter: string): string | null {
  for (const key of EXCEL_LITE_FRONTMATTER_KEYS) {
    const pattern = new RegExp(`(^|\\n)[ \\t]*${key}[ \\t]*:`, "i");
    if (pattern.test(frontmatter)) return key;
  }
  return null;
}

function splitFrontmatter(content: string): { frontmatter: string | null; body: string } {
  const match = FRONTMATTER_RE.exec(content);
  if (!match) return { frontmatter: null, body: content };
  return { frontmatter: match[0], body: content.slice(match[0].length) };
}

export function hasExcelLiteFrontmatter(content: string): boolean {
  const { frontmatter } = splitFrontmatter(content);
  if (!frontmatter) return false;
  const match = FRONTMATTER_RE.exec(frontmatter);
  return Boolean(match && excelLiteFrontmatterKey(match[1] ?? ""));
}

/** True for Obsidian Excel Lite's sheet file extensions. */
export function isExcelLitePath(path: string): boolean {
  return /\.(?:sheet\.md|univer\.md|sheet)$/i.test(path);
}

export function isExcelLiteContent(content: string): boolean {
  if (hasExcelLiteFrontmatter(content)) return true;
  return SHEET_FENCE_RE.test(content);
}

/**
 * True when the whole file should open in the spreadsheet editor (matches the
 * desktop plugin's view routing): sheet extensions or Excel Lite frontmatter.
 */
export function isExcelLiteFile(path: string, content?: string): boolean {
  if (/\.mdenc$/i.test(path)) return false;
  if (isExcelLitePath(path)) return true;
  return typeof content === "string" && hasExcelLiteFrontmatter(content);
}

function findSheetBlock(
  content: string,
): { start: number; end: number; json: string } | null {
  const match = SHEET_FENCE_RE.exec(content);
  if (!match) return null;
  return {
    start: match.index,
    end: match.index + match[0].length,
    json: match[1] ?? "",
  };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function clampPositiveInt(value: unknown, fallback: number, max: number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.min(Math.floor(n), max);
}

function normalizeSheet(raw: unknown, fallbackId: string, index: number): ExcelLiteSheet {
  const sheet = asRecord(raw) ?? {};
  const id = typeof sheet.id === "string" && sheet.id ? sheet.id : fallbackId;
  const name =
    typeof sheet.name === "string" && sheet.name.trim()
      ? sheet.name
      : index === 0
        ? "Sheet1"
        : `Sheet${index + 1}`;
  sheet.id = id;
  sheet.name = name;
  sheet.tabColor = typeof sheet.tabColor === "string" ? sheet.tabColor : "";
  sheet.hidden = typeof sheet.hidden === "number" ? sheet.hidden : 0;
  const freeze = asRecord(sheet.freeze) ?? {};
  sheet.freeze = {
    ...freeze,
    xSplit: clampPositiveInt(freeze.xSplit, 0, 1000),
    ySplit: clampPositiveInt(freeze.ySplit, 0, 1000),
    startRow: clampPositiveInt(freeze.startRow, 0, 1_000_000),
    startColumn: clampPositiveInt(freeze.startColumn, 0, 100_000),
  };
  sheet.rowCount = clampPositiveInt(sheet.rowCount, 100, 1_000_000);
  sheet.columnCount = clampPositiveInt(sheet.columnCount, 26, 16_384);
  const cellData = asRecord(sheet.cellData);
  sheet.cellData = cellData ?? {};
  if (!asRecord(sheet.rowData) && !Array.isArray(sheet.rowData)) sheet.rowData = [];
  if (!asRecord(sheet.columnData) && !Array.isArray(sheet.columnData)) {
    sheet.columnData = [];
  }
  sheet.mergeData = Array.isArray(sheet.mergeData)
    ? sheet.mergeData.filter((item): item is ExcelLiteMerge => {
        const range = asRecord(item);
        return Boolean(
          range &&
            typeof range.startRow === "number" &&
            typeof range.endRow === "number" &&
            typeof range.startColumn === "number" &&
            typeof range.endColumn === "number",
        );
      })
    : [];
  sheet.defaultRowHeight = clampPositiveInt(sheet.defaultRowHeight, 25, 2000);
  sheet.defaultColumnWidth = clampPositiveInt(sheet.defaultColumnWidth, 100, 5000);
  sheet.showGridlines =
    sheet.showGridlines === 0 || sheet.showGridlines === 1 ? sheet.showGridlines : 1;
  sheet.rightToLeft = sheet.rightToLeft === 1 ? 1 : 0;
  return sheet as ExcelLiteSheet;
}

export function normalizeWorkbook(
  raw: unknown,
  fallbackName = "workbook",
): ExcelLiteWorkbook {
  const workbook = asRecord(raw);
  if (!workbook) throw new Error("Workbook JSON must be an object.");
  const sheetsRaw = asRecord(workbook.sheets) ?? {};
  const normalizedSheets: Record<string, ExcelLiteSheet> = {};
  const rawOrder = Array.isArray(workbook.sheetOrder)
    ? workbook.sheetOrder.filter((id): id is string => typeof id === "string")
    : [];
  const order: string[] = [];
  for (const id of rawOrder) {
    const rawSheet = asRecord(sheetsRaw[id]);
    if (!rawSheet) continue;
    normalizedSheets[id] = normalizeSheet(rawSheet, id, order.length);
    order.push(id);
  }
  for (const [id, rawSheet] of Object.entries(sheetsRaw)) {
    if (id in normalizedSheets) continue;
    normalizedSheets[id] = normalizeSheet(rawSheet, id, order.length);
    order.push(id);
  }
  if (order.length === 0) {
    const sheet = createBlankSheet("sheet-1", "Sheet1");
    normalizedSheets["sheet-1"] = sheet;
    order.push("sheet-1");
  }
  workbook.sheets = normalizedSheets;
  workbook.sheetOrder = order;
  const styles = asRecord(workbook.styles);
  workbook.styles = styles ?? {};
  if (typeof workbook.id !== "string" || !workbook.id) workbook.id = fallbackName;
  if (typeof workbook.name !== "string" || !workbook.name) workbook.name = fallbackName;
  if (typeof workbook.appVersion !== "string") workbook.appVersion = "0.20.0";
  if (typeof workbook.locale !== "string") workbook.locale = "enUS";
  return workbook as ExcelLiteWorkbook;
}

export function createBlankSheet(
  id: string,
  name: string,
  rowCount = 100,
  columnCount = 26,
): ExcelLiteSheet {
  return {
    id,
    name,
    tabColor: "",
    hidden: 0,
    freeze: { xSplit: 0, ySplit: 0, startRow: 0, startColumn: 0 },
    rowCount,
    columnCount,
    cellData: {},
    rowData: [],
    columnData: [],
    mergeData: [],
    defaultRowHeight: 25,
    defaultColumnWidth: 100,
    zoomRatio: 0,
    scrollTop: 0,
    scrollLeft: 0,
    showGridlines: 1,
    rowHeader: { width: 46, hidden: 0 },
    columnHeader: { height: 20, hidden: 0 },
    rightToLeft: 0,
  };
}

/** Blank workbook matching the desktop plugin's `createBlankSheetData`. */
export function createBlankWorkbook(path?: string): ExcelLiteWorkbook {
  const id = path || "new-sheet";
  return {
    id,
    name: id,
    sheetOrder: ["sheet-1"],
    sheets: { "sheet-1": createBlankSheet("sheet-1", "Sheet1") },
    styles: {},
    appVersion: "0.20.0",
    locale: "enUS",
  };
}

export interface ParsedExcelLite {
  workbook: ExcelLiteWorkbook | null;
  error: string | null;
  hasBlock: boolean;
}

export function parseExcelLite(content: string, path?: string): ParsedExcelLite {
  const { body } = splitFrontmatter(content);
  const block = findSheetBlock(body);
  if (!block) {
    return { workbook: null, error: "No ```sheet code block found in this file.", hasBlock: false };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(block.json);
  } catch (error) {
    return {
      workbook: null,
      error: `Could not parse the Excel Lite workbook JSON: ${
        error instanceof Error ? error.message : "invalid JSON"
      }`,
      hasBlock: true,
    };
  }
  try {
    const workbook = normalizeWorkbook(parsed, path ?? "workbook");
    return { workbook, error: null, hasBlock: true };
  } catch (error) {
    return {
      workbook: null,
      error: error instanceof Error ? error.message : "Invalid Excel Lite workbook.",
      hasBlock: true,
    };
  }
}

/**
 * Serialize a workbook back to Excel Lite markdown. Preserves the original
 * frontmatter, any text before/after the sheet block, and when there was no
 * frontmatter adds `excel-lite: parsed` so the desktop plugin recognizes it.
 */
export function serializeExcelLite(
  workbook: ExcelLiteWorkbook,
  originalContent = "",
): string {
  const block = `\`\`\`sheet\n${JSON.stringify(workbook)}\n\`\`\``;
  const existingBlock = findSheetBlock(originalContent);
  if (existingBlock) {
    let prefix = originalContent.slice(0, existingBlock.start);
    const suffix = originalContent.slice(existingBlock.end);
    const trimmedPrefix = prefix.replace(/^\uFEFF/, "");
    if (!FRONTMATTER_RE.test(trimmedPrefix)) {
      const beforeText = trimmedPrefix.replace(/^\s+/, "");
      prefix = `---\nexcel-lite: parsed\n---\n\n${beforeText}`;
    }
    if (prefix.length > 0 && !prefix.endsWith("\n")) prefix += "\n";
    return prefix + block + suffix;
  }
  const frontmatterMatch = FRONTMATTER_RE.exec(originalContent);
  const frontmatter = frontmatterMatch?.[0]?.trimEnd() ?? "---\nexcel-lite: parsed\n---";
  return `${frontmatter}\n\n${block}\n`;
}

export function excelLiteStarterContent(path?: string): string {
  return serializeExcelLite(createBlankWorkbook(path));
}

/* -------------------------------------------------------------------------- */
/*                            Workbook data access                            */
/* -------------------------------------------------------------------------- */

export function getOrderedSheets(workbook: ExcelLiteWorkbook): ExcelLiteSheet[] {
  const sheets = workbook.sheets ?? {};
  const order = (
    workbook.sheetOrder ??
    Object.keys(sheets)
  ).filter((id) => Boolean(sheets[id]));
  if (order.length === 0) return Object.values(sheets);
  return order.map((id) => sheets[id] as ExcelLiteSheet);
}

export function getSheetById(
  workbook: ExcelLiteWorkbook,
  sheetId: string,
): ExcelLiteSheet | undefined {
  return workbook.sheets?.[sheetId];
}

export function getIndexedItem<T>(
  collection: Record<string, T> | T[] | undefined,
  index: number,
): T | undefined {
  if (!collection) return undefined;
  if (Array.isArray(collection)) return collection[index];
  return (collection as Record<string, T>)[String(index)];
}

/** Raw user-facing cell input (formula source, scalar value, or rich text). */
export function getCellInputText(cell: ExcelLiteCell | undefined): string {
  if (!cell) return "";
  if (typeof cell.f === "string" && cell.f.trim().length > 0) return cell.f;
  if (cell.v !== undefined && cell.v !== null && cell.v !== "") {
    if (cell.t === 3) {
      if (typeof cell.v === "boolean") return cell.v ? "TRUE" : "FALSE";
      const upper = String(cell.v).toUpperCase();
      if (upper === "TRUE" || upper === "FALSE") return upper;
    }
    if (typeof cell.v === "boolean") return cell.v ? "TRUE" : "FALSE";
    return String(cell.v);
  }
  const stream = cell.p?.body?.dataStream;
  if (typeof stream === "string") return stream.replace(/\r?\n$/, "");
  return "";
}

export interface SheetRenderBounds {
  /** Sheet dimensions (rowCount/columnCount), at least covering any stored data. */
  rowCount: number;
  columnCount: number;
  /** Highest row/column index containing content, style or merge (-1 if empty). */
  usedRow: number;
  usedCol: number;
}

/** Dimensions and used range of a sheet, tolerating out-of-range stored cells. */
export function getSheetRenderBounds(sheet: ExcelLiteSheet): SheetRenderBounds {
  let usedRow = -1;
  let usedCol = -1;
  const cellData = sheet.cellData ?? {};
  for (const rowKey of Object.keys(cellData)) {
    const row = Number(rowKey);
    if (!Number.isInteger(row) || row < 0) continue;
    const rowMap = cellData[rowKey];
    if (!rowMap) continue;
    for (const colKey of Object.keys(rowMap)) {
      const col = Number(colKey);
      if (!Number.isInteger(col) || col < 0) continue;
      const cell = rowMap[colKey];
      if (!cell) continue;
      const hasContent =
        cell.v !== undefined ||
        cell.f !== undefined ||
        cell.p !== undefined ||
        cell.s !== undefined ||
        cell.n !== undefined;
      if (!hasContent) continue;
      if (row > usedRow) usedRow = row;
      if (col > usedCol) usedCol = col;
    }
  }
  for (const merge of sheet.mergeData ?? []) {
    const maxRow = Math.max(merge.startRow, merge.endRow);
    const maxCol = Math.max(merge.startColumn, merge.endColumn);
    if (maxRow > usedRow) usedRow = maxRow;
    if (maxCol > usedCol) usedCol = maxCol;
  }
  for (const [key, rowData] of Object.entries(sheet.rowData ?? {})) {
    const row = Number(key);
    if (!Number.isInteger(row) || row < 0) continue;
    if (rowData && (rowData.h !== undefined || rowData.s !== undefined)) {
      if (row > usedRow) usedRow = row;
    }
  }
  for (const [key, colData] of Object.entries(sheet.columnData ?? {})) {
    const col = Number(key);
    if (!Number.isInteger(col) || col < 0) continue;
    if (colData && (colData.w !== undefined || colData.s !== undefined)) {
      if (col > usedCol) usedCol = col;
    }
  }
  return {
    rowCount: Math.max(sheet.rowCount ?? 100, usedRow + 1),
    columnCount: Math.max(sheet.columnCount ?? 26, usedCol + 1),
    usedRow,
    usedCol,
  };
}

export function getCell(
  sheet: ExcelLiteSheet,
  row: number,
  col: number,
): ExcelLiteCell | undefined {
  return sheet.cellData?.[String(row)]?.[String(col)];
}

export function setCellRaw(
  sheet: ExcelLiteSheet,
  row: number,
  col: number,
  cell: ExcelLiteCell | null,
): void {
  const cellData = (sheet.cellData ??= {});
  const rowKey = String(row);
  const colKey = String(col);
  if (cell === null) {
    const rowMap = cellData[rowKey];
    if (!rowMap) return;
    delete rowMap[colKey];
    if (Object.keys(rowMap).length === 0) delete cellData[rowKey];
    return;
  }
  const rowMap = (cellData[rowKey] ??= {});
  rowMap[colKey] = cell;
}

export function getRowHeight(sheet: ExcelLiteSheet, row: number): number {
  const data = getIndexedItem(sheet.rowData, row);
  if (data?.hd === 1) return 0;
  const height = data?.h;
  return typeof height === "number" && Number.isFinite(height) && height > 0
    ? Math.min(height, 1000)
    : sheet.defaultRowHeight ?? 25;
}

export function getColumnWidth(sheet: ExcelLiteSheet, col: number): number {
  const data = getIndexedItem(sheet.columnData, col);
  if (data?.hd === 1) return 0;
  const width = data?.w;
  return typeof width === "number" && Number.isFinite(width) && width > 0
    ? Math.min(width, 2000)
    : sheet.defaultColumnWidth ?? 100;
}

export function resolveStyle(
  workbook: ExcelLiteWorkbook,
  styleRef: string | ExcelLiteStyle | null | undefined,
): ExcelLiteStyle | undefined {
  if (!styleRef) return undefined;
  if (typeof styleRef === "string") {
    return workbook.styles?.[styleRef] ?? undefined;
  }
  return typeof styleRef === "object" ? styleRef : undefined;
}

export function getEffectiveCellStyle(
  workbook: ExcelLiteWorkbook,
  sheet: ExcelLiteSheet,
  row: number,
  col: number,
): ExcelLiteStyle | undefined {
  const columnStyle = resolveStyle(
    workbook,
    getIndexedItem(sheet.columnData, col)?.s,
  );
  const rowStyle = resolveStyle(workbook, getIndexedItem(sheet.rowData, row)?.s);
  const cellStyle = resolveStyle(workbook, getCell(sheet, row, col)?.s);
  if (!columnStyle && !rowStyle && !cellStyle) return undefined;
  return { ...columnStyle, ...rowStyle, ...cellStyle };
}

/** Build a map `row:col` → merge range for quick merge lookups. */
export function buildMergeLookup(
  sheet: ExcelLiteSheet,
): Map<string, { anchor: boolean; merge: ExcelLiteMerge }> {
  const lookup = new Map<string, { anchor: boolean; merge: ExcelLiteMerge }>();
  for (const merge of sheet.mergeData ?? []) {
    const startRow = Math.min(merge.startRow, merge.endRow);
    const endRow = Math.max(merge.startRow, merge.endRow);
    const startCol = Math.min(merge.startColumn, merge.endColumn);
    const endCol = Math.max(merge.startColumn, merge.endColumn);
    if (startRow === endRow && startCol === endCol) continue;
    for (let r = startRow; r <= endRow; r += 1) {
      for (let c = startCol; c <= endCol; c += 1) {
        lookup.set(`${r}:${c}`, {
          anchor: r === startRow && c === startCol,
          merge: { ...merge, startRow, endRow, startColumn: startCol, endColumn: endCol },
        });
      }
    }
  }
  return lookup;
}

/* -------------------------------------------------------------------------- */
/*                          Values + formula evaluation                       */
/* -------------------------------------------------------------------------- */

const ERROR_LITERAL = /^#(?:NULL!|DIV\/0!|VALUE!|REF!|NAME\?|NUM!|N\/A|SPILL!|CALC!)$/;

export function isFormulaError(value: unknown): value is string {
  return typeof value === "string" && ERROR_LITERAL.test(value);
}

function rawCellScalar(cell: ExcelLiteCell | undefined): FormulaScalar {
  if (!cell) return null;
  if (cell.v === undefined || cell.v === null || cell.v === "") {
    const stream = cell.p?.body?.dataStream;
    if (typeof stream === "string" && stream.length > 0) {
      return stream.replace(/\r?\n$/, "").replace(/\n/g, " ");
    }
    return null;
  }
  const v = cell.v;
  if (cell.t === 3) {
    if (typeof v === "boolean") return v;
    const upper = String(v).toUpperCase();
    if (upper === "TRUE") return true;
    if (upper === "FALSE") return false;
    return Boolean(v);
  }
  if (cell.t === 2) {
    if (typeof v === "number") return v;
    const num = Number(v);
    return Number.isFinite(num) ? num : String(v);
  }
  if (typeof v === "number") return v;
  if (typeof v === "boolean") return v;
  return String(v);
}

export interface WorkbookEvaluator {
  /** Scalar displayed/computed value for a cell (recalculates formulas). */
  getValue: (sheetId: string, row: number, col: number) => FormulaScalar;
  /** Display string after number/date formatting. */
  getDisplayText: (
    sheetId: string,
    row: number,
    col: number,
    pattern?: string | null,
  ) => string;
  /** True when the cell has a formula. */
  hasFormula: (sheetId: string, row: number, col: number) => boolean;
  /** Evaluate a single cell and return the raw formula result (with errors). */
  evaluateCell: (sheetId: string, row: number, col: number) => FormulaScalar;
}

export function createWorkbookEvaluator(workbook: ExcelLiteWorkbook): WorkbookEvaluator {
  const memo = new Map<string, FormulaScalar>();
  const visiting = new Set<string>();
  const sheetIdsByName = new Map<string, string>();
  for (const sheet of getOrderedSheets(workbook)) {
    const id = sheet.id ?? "";
    if (!id) continue;
    if (sheet.name) sheetIdsByName.set(sheet.name.toLowerCase(), id);
    sheetIdsByName.set(id.toLowerCase(), id);
  }

  const getSheetByName = (name: string): string | null => {
    const key = name.toLowerCase();
    return sheetIdsByName.get(key) ?? sheetIdsByName.get(`'${key}'`) ?? null;
  };

  const getSheetDimensions = (sheetId: string): { rowCount: number; columnCount: number } => {
    const sheet = getSheetById(workbook, sheetId);
    return {
      rowCount: sheet?.rowCount ?? 100,
      columnCount: sheet?.columnCount ?? 26,
    };
  };

  const computeValue = (sheetId: string, row: number, col: number): FormulaScalar => {
    const key = `${sheetId}:${row}:${col}`;
    const cached = memo.get(key);
    if (cached !== undefined) return cached;
    const sheet = getSheetById(workbook, sheetId);
    if (!sheet) return null;
    if (row < 0 || col < 0) return null;
    if (visiting.has(key)) return "#REF!";
    const cell = getCell(sheet, row, col);
    if (!cell) {
      memo.set(key, null);
      return null;
    }
    visiting.add(key);
    let value: FormulaScalar;
    const formula = typeof cell.f === "string" ? cell.f.trim() : "";
    if (formula.startsWith("=")) {
      const ctx: FormulaContext = {
        sheetId,
        currentRow: row,
        currentCol: col,
        getSheetByName,
        getCellScalar: (targetSheetId, targetRow, targetCol) => {
          const dims = getSheetDimensions(targetSheetId);
          if (targetRow < 0 || targetCol < 0 || targetRow >= dims.rowCount || targetCol >= dims.columnCount) {
            return null;
          }
          return computeValue(targetSheetId, targetRow, targetCol);
        },
        getSheetDimensions,
      };
      let computed = evaluateFormula(formula, ctx);
      if (isFormulaError(computed)) {
        // Unsupported functions fall back to the cached value Univer stored.
        const fallback = rawCellScalar(cell);
        if (fallback !== null && !isFormulaError(fallback)) computed = fallback;
      }
      value = computed;
    } else {
      value = rawCellScalar(cell);
    }
    visiting.delete(key);
    memo.set(key, value);
    return value;
  };

  return {
    getValue: (sheetId, row, col) => computeValue(sheetId, row, col),
    getDisplayText: (sheetId, row, col, pattern) => {
      const sheet = getSheetById(workbook, sheetId);
      const cell = sheet ? getCell(sheet, row, col) : undefined;
      const value = computeValue(sheetId, row, col);
      if (value === null) return "";
      const cellPattern =
        typeof cell?.n?.pattern === "string" ? cell.n.pattern : undefined;
      const stylePattern = sheet
        ? getEffectiveCellStyle(workbook, sheet, row, col)?.n?.pattern
        : undefined;
      const resolvedPattern =
        cellPattern ?? (typeof stylePattern === "string" ? stylePattern : null);
      return formatCellValue(value, pattern ?? resolvedPattern);
    },
    hasFormula: (sheetId, row, col) => {
      const sheet = getSheetById(workbook, sheetId);
      const cell = sheet ? getCell(sheet, row, col) : undefined;
      return Boolean(cell && typeof cell.f === "string" && cell.f.trim().startsWith("="));
    },
    evaluateCell: (sheetId, row, col) => computeValue(sheetId, row, col),
  };
}

/**
 * Recalculate and refresh the cached `v`/`t` values of every formula cell so
 * the desktop plugin (and other readers) see up-to-date results. Errors leave
 * the existing cache untouched; Univer recalculates on open anyway.
 */
export function recalculateWorkbookCache(workbook: ExcelLiteWorkbook): void {
  const evaluator = createWorkbookEvaluator(workbook);
  for (const sheet of getOrderedSheets(workbook)) {
    const sheetId = sheet.id;
    if (!sheetId) continue;
    const cellData = sheet.cellData ?? {};
    for (const rowKey of Object.keys(cellData)) {
      const rowMap = cellData[rowKey];
      if (!rowMap) continue;
      const row = Number(rowKey);
      if (!Number.isInteger(row)) continue;
      for (const colKey of Object.keys(rowMap)) {
        const cell = rowMap[colKey];
        if (!cell || typeof cell.f !== "string" || !cell.f.trim().startsWith("=")) continue;
        const col = Number(colKey);
        if (!Number.isInteger(col)) continue;
        const value = evaluator.evaluateCell(sheetId, row, col);
        if (isFormulaError(value)) continue;
        if (value === null) {
          cell.v = null;
        } else if (typeof value === "number") {
          cell.v = value;
          cell.t = 2;
        } else if (typeof value === "boolean") {
          cell.v = value;
          cell.t = 3;
        } else {
          cell.v = value;
          cell.t = 1;
        }
      }
    }
  }
}

/* -------------------------------------------------------------------------- */
/*                               Cell editing                                 */
/* -------------------------------------------------------------------------- */

function inferInputScalar(input: string): { v: ExcelLiteCell["v"]; t: number } {
  if (input.startsWith("'")) {
    return { v: input.slice(1), t: 4 };
  }
  const trimmed = input.trim();
  if (trimmed === "") return { v: null, t: 1 };
  const upper = trimmed.toUpperCase();
  if (upper === "TRUE" || upper === "FALSE") {
    return { v: upper, t: 3 };
  }
  if (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(trimmed)) {
    const num = Number(trimmed);
    if (Number.isFinite(num)) return { v: num, t: 2 };
  }
  return { v: input, t: 1 };
}

/**
 * Set a cell from user input (raw text or a formula starting with `=`).
 * Preserves the cell's style and unknown plugin fields.
 */
export function setCellFromInput(
  workbook: ExcelLiteWorkbook,
  sheetId: string,
  row: number,
  col: number,
  input: string,
): void {
  const sheet = getSheetById(workbook, sheetId);
  if (!sheet) return;
  const existing = getCell(sheet, row, col);
  const cell: ExcelLiteCell = existing ? { ...existing } : {};
  delete cell.v;
  delete cell.t;
  delete cell.f;
  if (input.startsWith("=")) {
    cell.f = input;
    cell.t = 2;
  } else if (input === "") {
    // Clearing a cell removes content but keeps any style (`s` / `n`).
    delete cell.v;
    delete cell.t;
    delete cell.f;
    delete cell.p;
  } else {
    const parsed = inferInputScalar(input);
    if (parsed.v === null) {
      delete cell.v;
      delete cell.t;
    } else {
      cell.v = parsed.v;
      cell.t = parsed.t;
    }
  }
  const hasContent =
    cell.s !== undefined ||
    cell.n !== undefined ||
    cell.v !== undefined ||
    cell.f !== undefined ||
    cell.p !== undefined;
  setCellRaw(sheet, row, col, hasContent ? cell : null);
}

export function clearCell(
  workbook: ExcelLiteWorkbook,
  sheetId: string,
  row: number,
  col: number,
): void {
  const sheet = getSheetById(workbook, sheetId);
  if (!sheet) return;
  const existing = getCell(sheet, row, col);
  if (!existing) return;
  const cell: ExcelLiteCell = { ...existing };
  delete cell.v;
  delete cell.t;
  delete cell.f;
  delete cell.p;
  const hasStyle = cell.s !== undefined || cell.n !== undefined;
  setCellRaw(sheet, row, col, hasStyle ? cell : null);
}

function styleIdFor(workbook: ExcelLiteWorkbook, style: ExcelLiteStyle): string {
  const styles = (workbook.styles ??= {});
  const target = JSON.stringify(style);
  for (const [id, existing] of Object.entries(styles)) {
    if (existing && JSON.stringify(existing) === target) return id;
  }
  let counter = Object.keys(styles).length;
  let id = `s${counter}`;
  while (id in styles) {
    counter += 1;
    id = `s${counter}`;
  }
  styles[id] = style;
  return id;
}

/**
 * Apply a style mutation to one or more cells. Creates a new style entry per
 * distinct result (deduplicating identical styles) so shared style ids used by
 * other cells are never mutated in place.
 */
export function updateCellStyles(
  workbook: ExcelLiteWorkbook,
  sheetId: string,
  targets: Array<{ row: number; col: number }>,
  updater: (style: ExcelLiteStyle) => void,
): void {
  const sheet = getSheetById(workbook, sheetId);
  if (!sheet) return;
  for (const { row, col } of targets) {
    const effective = getEffectiveCellStyle(workbook, sheet, row, col) ?? {};
    const next: ExcelLiteStyle = { ...effective };
    updater(next);
    for (const key of Object.keys(next)) {
      const value = next[key];
      if (value === undefined || value === null || value === "") delete next[key];
    }
    const existing = getCell(sheet, row, col);
    if (Object.keys(next).length === 0) {
      if (existing) {
        const cell = { ...existing };
        delete cell.s;
        const hasContent =
          cell.v !== undefined ||
          cell.f !== undefined ||
          cell.p !== undefined ||
          cell.n !== undefined;
        setCellRaw(sheet, row, col, hasContent ? cell : null);
      }
      continue;
    }
    const cell: ExcelLiteCell = existing ? { ...existing } : {};
    cell.s = styleIdFor(workbook, next);
    setCellRaw(sheet, row, col, cell);
  }
}

/* -------------------------------------------------------------------------- */
/*                             Sheet management                               */
/* -------------------------------------------------------------------------- */

export function addSheet(workbook: ExcelLiteWorkbook): string {
  const sheets = (workbook.sheets ??= {});
  let index = Object.keys(sheets).length + 1;
  let id = `sheet-${index}`;
  while (id in sheets) {
    index += 1;
    id = `sheet-${index}`;
  }
  let nameIndex = index;
  let name = `Sheet${nameIndex}`;
  const existingNames = new Set(
    Object.values(sheets).map((sheet) => (sheet.name ?? "").toLowerCase()),
  );
  while (existingNames.has(name.toLowerCase())) {
    nameIndex += 1;
    name = `Sheet${nameIndex}`;
  }
  sheets[id] = createBlankSheet(id, name);
  (workbook.sheetOrder ??= []).push(id);
  return id;
}

export function deleteSheet(workbook: ExcelLiteWorkbook, sheetId: string): boolean {
  const sheets = workbook.sheets ?? {};
  const order = workbook.sheetOrder ?? Object.keys(sheets);
  if (order.length <= 1 || !sheets[sheetId]) return false;
  delete sheets[sheetId];
  workbook.sheetOrder = order.filter((id) => id !== sheetId);
  return true;
}

export function renameSheet(
  workbook: ExcelLiteWorkbook,
  sheetId: string,
  newName: string,
): boolean {
  const sheet = workbook.sheets?.[sheetId];
  const trimmed = newName.trim();
  if (!sheet || !trimmed) return false;
  const duplicate = Object.values(workbook.sheets ?? {}).some(
    (candidate) =>
      candidate !== sheet &&
      (candidate.name ?? "").trim().toLowerCase() === trimmed.toLowerCase(),
  );
  if (duplicate) return false;
  sheet.name = trimmed.slice(0, 100);
  return true;
}

/* -------------------------------------------------------------------------- */
/*                          Display style helpers                            */
/* -------------------------------------------------------------------------- */

const THEME_COLORS = [
  "#000000",
  "#ffffff",
  "#44546a",
  "#e7e6e6",
  "#4472c4",
  "#ed7d31",
  "#a5a5a5",
  "#ffc000",
  "#5b9bd5",
  "#70ad47",
  "#0563c1",
  "#954f72",
];

function normalizeColorText(rgb: string): string {
  const value = rgb.trim();
  if (!value) return "";
  if (value.startsWith("#")) {
    const hex = value.slice(1);
    if (/^[0-9a-fA-F]{6}$/.test(hex)) return `#${hex}`;
    // Eight-digit hex is ARGB (Excel/Univer); CSS expects RRGGBB.
    if (/^[0-9a-fA-F]{8}$/.test(hex)) return `#${hex.slice(-6)}`;
    return value;
  }
  if (/^[0-9a-fA-F]{6}$/.test(value)) return `#${value}`;
  if (/^[0-9a-fA-F]{8}$/.test(value)) return `#${value.slice(-6)}`;
  if (/^rgb/i.test(value)) return value;
  return value;
}

export function cssColor(color: ExcelLiteColor | null | undefined): string | undefined {
  if (!color) return undefined;
  if (typeof color.rgb === "string" && color.rgb.trim()) {
    return normalizeColorText(color.rgb);
  }
  if (typeof color.th === "number" && Number.isInteger(color.th)) {
    return THEME_COLORS[((color.th % THEME_COLORS.length) + THEME_COLORS.length) % THEME_COLORS.length];
  }
  return undefined;
}

function borderCss(side: ExcelLiteBorderSide | null | undefined): string | undefined {
  if (!side || !side.s) return undefined;
  const styleMap: Record<number, string> = {
    0: "none",
    1: "1px solid",
    2: "1px solid",
    3: "1px dotted",
    4: "1px dashed",
    5: "1px dash-dot",
    6: "1px dash-dot",
    7: "3px double",
    8: "2px solid",
    9: "2px dashed",
    10: "2px dash-dot",
    11: "2px dash-dot",
    12: "2px dashed",
    13: "3px solid",
  };
  const style = styleMap[side.s] ?? "1px solid";
  if (style === "none") return undefined;
  const color = cssColor(side.cl) ?? "#8a8a8a";
  // CSS has no dash-dot keyword; approximate with dashed.
  const resolved = style.includes("dash-dot") ? style.replace("dash-dot", "dashed") : style;
  return `${resolved} ${color}`;
}

export interface CellCssStyle {
  backgroundColor?: string;
  color?: string;
  fontWeight?: number;
  fontStyle?: string;
  textDecoration?: string;
  fontSize?: string;
  fontFamily?: string;
  textAlign?: "left" | "center" | "right" | "justify";
  verticalAlign?: "top" | "middle" | "bottom";
  whiteSpace?: "nowrap" | "pre-wrap" | "pre";
  borderTop?: string;
  borderRight?: string;
  borderBottom?: string;
  borderLeft?: string;
}

export function cellCssStyle(
  workbook: ExcelLiteWorkbook,
  sheet: ExcelLiteSheet,
  row: number,
  col: number,
): CellCssStyle {
  const style = getEffectiveCellStyle(workbook, sheet, row, col);
  if (!style) return {};
  const css: CellCssStyle = {};
  const bg = cssColor(style.bg);
  if (bg) css.backgroundColor = bg;
  const fg = cssColor(style.cl);
  if (fg) css.color = fg;
  if (style.bl === 1) css.fontWeight = 700;
  if (style.it === 1) css.fontStyle = "italic";
  const decorations: string[] = [];
  const ul = style.ul;
  if ((typeof ul === "number" && ul === 1) || (typeof ul === "object" && ul?.s === 1)) {
    decorations.push("underline");
  }
  const st = style.st;
  if ((typeof st === "number" && st === 1) || (typeof st === "object" && st?.s === 1)) {
    decorations.push("line-through");
  }
  if (decorations.length > 0) css.textDecoration = decorations.join(" ");
  if (typeof style.fs === "number" && style.fs > 0) {
    css.fontSize = `${Math.min(style.fs, 200)}pt`;
  }
  if (typeof style.ff === "string" && style.ff.trim()) {
    css.fontFamily = `${style.ff}, ui-sans-serif, system-ui, sans-serif`;
  }
  if (style.ht === 2 || style.ht === 3 || style.ht === 1 || style.ht === 4) {
    css.textAlign =
      style.ht === 2 ? "center" : style.ht === 3 ? "right" : style.ht === 4 ? "justify" : "left";
  }
  if (style.vt === 1) css.verticalAlign = "top";
  else if (style.vt === 2) css.verticalAlign = "middle";
  else if (style.vt === 3) css.verticalAlign = "bottom";
  if (style.tb === 3) css.whiteSpace = "pre-wrap";
  else if (style.tb === 2) css.whiteSpace = "pre";
  if (style.bd) {
    const top = borderCss(style.bd.t);
    const right = borderCss(style.bd.r);
    const bottom = borderCss(style.bd.b);
    const left = borderCss(style.bd.l);
    if (top) css.borderTop = top;
    if (right) css.borderRight = right;
    if (bottom) css.borderBottom = bottom;
    if (left) css.borderLeft = left;
  }
  return css;
}

export function isCellNumeric(value: FormulaScalar): boolean {
  return typeof value === "number";
}

export function cellRefLabel(row: number, col: number): string {
  let n = col + 1;
  let letters = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return `${letters}${row + 1}`;
}

/** Parse an A1-style range such as `A1:C5` (used for Excel Lite embeds). */
export function parseA1Range(
  input: string,
): { startRow: number; startCol: number; endRow: number; endCol: number } | null {
  const match = /^\$?([A-Za-z]{1,3})\$?([1-9]\d*)(?::\$?([A-Za-z]{1,3})\$?([1-9]\d*))?$/.exec(
    input.trim(),
  );
  if (!match) return null;
  const toCol = (letters: string): number => {
    let result = 0;
    for (const ch of letters.toUpperCase()) result = result * 26 + (ch.charCodeAt(0) - 64);
    return result - 1;
  };
  const r1 = Number(match[2]) - 1;
  const c1 = toCol(match[1] ?? "A");
  const r2 = match[4] ? Number(match[4]) - 1 : r1;
  const c2 = match[3] ? toCol(match[3]) : c1;
  return {
    startRow: Math.min(r1, r2),
    startCol: Math.min(c1, c2),
    endRow: Math.max(r1, r2),
    endCol: Math.max(c1, c2),
  };
}
