"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  AlertTriangle,
  Baseline,
  Bold,
  Check,
  Eraser,
  Grid3X3,
  Italic,
  Merge,
  PaintBucket,
  Pencil,
  Plus,
  Snowflake,
  SplitSquareHorizontal,
  Strikethrough,
  Trash2,
  Underline,
  X,
} from "lucide-react";
import { useVault } from "@/components/workspace/VaultProvider";
import {
  addSheet,
  buildMergeLookup,
  clearCell,
  createWorkbookEvaluator,
  cssColor,
  deleteSheet,
  getCell,
  getCellInputText,
  getEffectiveCellStyle,
  getIndexedItem,
  getOrderedSheets,
  getSheetById,
  getSheetRenderBounds,
  parseExcelLite,
  recalculateWorkbookCache,
  renameSheet,
  serializeExcelLite,
  setCellFromInput,
  setCellRaw,
  updateCellStyles,
  type ExcelLiteCell,
  type ExcelLiteSheet,
  type ExcelLiteColor,
  type ExcelLiteStyle,
  type ExcelLiteWorkbook,
} from "@/lib/excellite";
import { columnIndexToLetters } from "@/lib/excellite-formula";
import { cn } from "@/lib/utils";
import { SpreadsheetGrid, type GridEditing, type GridSelection } from "./SpreadsheetGrid";

interface SpreadsheetEditorProps {
  tabId: string;
  path: string;
  content: string;
  onChange: (content: string) => void;
}

const DEFAULT_SELECTION: GridSelection = {
  anchorRow: 0,
  anchorCol: 0,
  activeRow: 0,
  activeCol: 0,
};

type EditSource = "cell" | "formula";
type MoveDirection = "up" | "down" | "left" | "right";

interface EditingState {
  sheetId: string;
  row: number;
  col: number;
  value: string;
  source: EditSource;
  selectAll: boolean;
}

interface RenameState {
  sheetId: string;
  value: string;
}

interface LimitsState {
  sheetId: string;
  rows: number;
  cols: number;
}

const FONT_SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36];
const MAX_FORMAT_CELLS = 12_000;

const NUMBER_FORMATS: Array<{ label: string; value: string }> = [
  { label: "General", value: "" },
  { label: "Number · 0.00", value: "0.00" },
  { label: "Integer · 0", value: "0" },
  { label: "Percent · 0%", value: "0%" },
  { label: "Currency · $#,##0.00", value: "$#,##0.00" },
  { label: "Date · yyyy-mm-dd", value: "yyyy-mm-dd" },
  { label: "Time · hh:mm:ss", value: "hh:mm:ss" },
  { label: "Text · @", value: "@" },
];

function cellRef(row: number, col: number): string {
  return `${columnIndexToLetters(col)}${row + 1}`;
}

function colorInputValue(color: ExcelLiteColor | null | undefined, fallback: string): string {
  const value = cssColor(color);
  if (value && /^#[0-9a-f]{6}$/i.test(value)) return value;
  return fallback;
}

function selectionBounds(selection: GridSelection): {
  startRow: number;
  endRow: number;
  startColumn: number;
  endColumn: number;
} {
  return {
    startRow: Math.min(selection.anchorRow, selection.activeRow),
    endRow: Math.max(selection.anchorRow, selection.activeRow),
    startColumn: Math.min(selection.anchorCol, selection.activeCol),
    endColumn: Math.max(selection.anchorCol, selection.activeCol),
  };
}

function initialLimits(sheet: ReturnType<typeof getOrderedSheets>[number]): {
  rows: number;
  cols: number;
} {
  const bounds = getSheetRenderBounds(sheet);
  const rows = Math.min(bounds.rowCount, Math.min(200, Math.max(100, bounds.usedRow + 21)));
  const cols = Math.min(bounds.columnCount, Math.min(50, Math.max(26, bounds.usedCol + 6)));
  return { rows: Math.max(1, rows), cols: Math.max(1, cols) };
}

/**
 * Outer component: parses the Excel Lite file and shows an error/raw-editor
 * fallback when the `sheet` block is missing or malformed.
 */
export function SpreadsheetEditor({ tabId, path, content, onChange }: SpreadsheetEditorProps) {
  const parsed = useMemo(() => parseExcelLite(content, path), [content, path]);
  const evaluator = useMemo(
    () => (parsed.workbook ? createWorkbookEvaluator(parsed.workbook) : null),
    [parsed.workbook],
  );
  const [rawMode, setRawMode] = useState(false);

  if (rawMode) {
    return (
      <RawSheetEditor
        content={content}
        onChange={onChange}
        onClose={parsed.workbook && evaluator ? () => setRawMode(false) : undefined}
        notice={
          parsed.workbook
            ? "Raw Markdown source"
            : "The sheet data could not be parsed. Fix the JSON or frontmatter below."
        }
      />
    );
  }

  if (!parsed.workbook || !evaluator) {
    return (
      <div className="ow-sheet-error-screen" data-ow-sheet-error="true">
        <div className="ow-sheet-error-card">
          <div className="ow-sheet-error-icon">
            <AlertTriangle className="h-5 w-5 text-[#f59e0b]" />
          </div>
          <h2>Excel Lite sheet</h2>
          <p className="ow-sheet-error-message">{parsed.error ?? "Invalid workbook data."}</p>
          <p className="ow-sheet-error-path">{path}</p>
          <p className="ow-sheet-error-hint">
            Excel Lite files contain an <code>excel-lite: parsed</code> frontmatter marker and a{" "}
            <code>```sheet</code> code block with Univer workbook JSON.
          </p>
          <button
            type="button"
            className="ow-btn ow-btn-primary"
            onClick={() => setRawMode(true)}
          >
            <Pencil className="h-3.5 w-3.5" />
            Edit raw Markdown
          </button>
        </div>
      </div>
    );
  }

  return (
    <SpreadsheetEditorInner
      key={tabId}
      path={path}
      content={content}
      onChange={onChange}
      workbook={parsed.workbook}
      evaluator={evaluator}
    />
  );
}

function RawSheetEditor({
  content,
  onChange,
  onClose,
  notice,
}: {
  content: string;
  onChange: (content: string) => void;
  onClose?: () => void;
  notice: string;
}) {
  return (
    <div className="ow-sheet-raw-wrap">
      <div className="ow-sheet-raw-banner">
        <span className="flex min-w-0 items-center gap-2">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#f59e0b]" />
          <span className="truncate">{notice}</span>
        </span>
        {onClose && (
          <button type="button" className="ow-btn ow-btn-secondary ow-btn-sm" onClick={onClose}>
            Back to sheet
          </button>
        )}
      </div>
      <textarea
        className="ow-sheet-raw"
        value={content}
        onChange={(event) => onChange(event.target.value)}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        aria-label="Raw Excel Lite Markdown source"
      />
    </div>
  );
}

function SpreadsheetEditorInner({
  path,
  content,
  onChange,
  workbook,
  evaluator,
}: {
  path: string;
  content: string;
  onChange: (content: string) => void;
  workbook: ExcelLiteWorkbook;
  evaluator: ReturnType<typeof createWorkbookEvaluator>;
}) {
  const { confirm, addToast } = useVault();
  const orderedSheets = useMemo(() => getOrderedSheets(workbook), [workbook]);
  const [activeSheetId, setActiveSheetId] = useState(() => orderedSheets[0]?.id ?? "sheet-1");
  const activeSheet = workbook.sheets?.[activeSheetId] ?? orderedSheets[0];
  const sheetId = activeSheet?.id ?? "";
  const sheet = activeSheet as ExcelLiteSheet;
  const bounds = useMemo(() => getSheetRenderBounds(sheet), [sheet]);
  const mergeLookup = useMemo(() => buildMergeLookup(sheet), [sheet]);

  const defaultLimits = useMemo(() => initialLimits(sheet), [sheet]);
  const [limitsState, setLimitsState] = useState<LimitsState>(() => ({
    sheetId,
    rows: defaultLimits.rows,
    cols: defaultLimits.cols,
  }));
  const rowLimit = limitsState.sheetId === sheetId ? limitsState.rows : defaultLimits.rows;
  const colLimit = limitsState.sheetId === sheetId ? limitsState.cols : defaultLimits.cols;

  const [selectionState, setSelectionState] = useState<{
    sheetId: string;
    selection: GridSelection;
  }>(() => ({ sheetId, selection: DEFAULT_SELECTION }));
  const selection =
    selectionState.sheetId === sheetId ? selectionState.selection : DEFAULT_SELECTION;

  const [editing, setEditing] = useState<EditingState | null>(null);
  const editingRef = useRef<EditingState | null>(null);
  const [editNonce, setEditNonce] = useState(0);
  const editInputRef = useRef<HTMLInputElement | null>(null);
  const formulaInputRef = useRef<HTMLInputElement | null>(null);
  const gridFocusRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);

  const [renameState, setRenameState] = useState<RenameState | null>(null);
  const renameRef = useRef<RenameState | null>(null);
  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const setRename = (next: RenameState | null) => {
    renameRef.current = next;
    setRenameState(next);
  };

  const setSelection = (
    next: GridSelection | ((previous: GridSelection) => GridSelection),
  ) => {
    setSelectionState((previous) => {
      const base = previous.sheetId === sheetId ? previous.selection : DEFAULT_SELECTION;
      const value = typeof next === "function" ? next(base) : next;
      return { sheetId, selection: value };
    });
  };

  const setLimits = (
    updater: (previous: { rows: number; cols: number }) => { rows: number; cols: number },
  ) => {
    setLimitsState((previous) => {
      const base =
        previous.sheetId === sheetId
          ? { rows: previous.rows, cols: previous.cols }
          : { rows: defaultLimits.rows, cols: defaultLimits.cols };
      const value = updater(base);
      return { sheetId, rows: value.rows, cols: value.cols };
    });
  };

  const updateEditingValue = (value: string) => {
    const current = editingRef.current;
    if (!current) return;
    const next = { ...current, value };
    editingRef.current = next;
    setEditing(next);
  };

  const activeEditing = editing && editing.sheetId === sheetId ? editing : null;

  const focusGrid = () => {
    requestAnimationFrame(() => {
      gridFocusRef.current?.focus({ preventScroll: true });
    });
  };

  useEffect(() => {
    const stopDragging = () => {
      draggingRef.current = false;
    };
    window.addEventListener("pointerup", stopDragging);
    window.addEventListener("pointercancel", stopDragging);
    return () => {
      window.removeEventListener("pointerup", stopDragging);
      window.removeEventListener("pointercancel", stopDragging);
    };
  }, []);

  useEffect(() => {
    if (editNonce === 0) return;
    const current = editingRef.current;
    if (!current) return;
    const input = current.source === "formula" ? formulaInputRef.current : editInputRef.current;
    if (!input) return;
    input.focus({ preventScroll: true });
    if (current.selectAll) {
      input.select();
      return;
    }
    const length = input.value.length;
    try {
      input.setSelectionRange(length, length);
    } catch {
      // Some input types (e.g. number/color) do not support selection ranges.
    }
  }, [editNonce]);

  const commitWorkbook = (mutate: (target: ExcelLiteWorkbook) => void) => {
    mutate(workbook);
    recalculateWorkbookCache(workbook);
    const nextContent = serializeExcelLite(workbook, content);
    if (nextContent !== content) onChange(nextContent);
  };

  const canonicalCell = (row: number, col: number): { row: number; col: number } => {
    const entry = mergeLookup.get(`${row}:${col}`);
    if (entry && !entry.anchor) {
      return { row: entry.merge.startRow, col: entry.merge.startColumn };
    }
    return { row, col };
  };

  const ensureCellVisible = (row: number, col: number) => {
    const ref = cellRef(row, col);
    requestAnimationFrame(() => {
      const cell = gridFocusRef.current?.querySelector<HTMLElement>(
        `td[data-ow-cell="${ref}"]`,
      );
      cell?.scrollIntoView({ block: "nearest", inline: "nearest" });
    });
  };

  const activeCell = getCell(sheet, selection.activeRow, selection.activeCol);
  const activeStyle = useMemo(
    () => getEffectiveCellStyle(workbook, sheet, selection.activeRow, selection.activeCol),
    [workbook, sheet, selection.activeRow, selection.activeCol],
  );
  const activePattern =
    typeof activeCell?.n?.pattern === "string"
      ? activeCell.n.pattern
      : typeof activeStyle?.n?.pattern === "string"
        ? activeStyle.n.pattern
        : "";

  const collectTargets = (): Array<{ row: number; col: number }> => {
    const range = selectionBounds(selection);
    const targets: Array<{ row: number; col: number }> = [];
    for (let r = range.startRow; r <= range.endRow; r += 1) {
      for (let c = range.startColumn; c <= range.endColumn; c += 1) {
        targets.push({ row: r, col: c });
        if (targets.length > MAX_FORMAT_CELLS) {
          addToast("That selection is too large to edit at once. Select fewer cells.", "error");
          return [];
        }
      }
    }
    return targets;
  };

  const applyStyle = (updater: (style: ExcelLiteStyle) => void) => {
    const targets = collectTargets();
    if (targets.length === 0) return;
    commitWorkbook((target) => {
      updateCellStyles(target, sheetId, targets, updater);
    });
  };

  const moveActive = (dr: number, dc: number, extend: boolean) => {
    const fromRow = selection.activeRow;
    const fromCol = selection.activeCol;
    const currentMerge = mergeLookup.get(`${fromRow}:${fromCol}`)?.merge;
    let row = fromRow;
    let col = fromCol;
    if (dr !== 0) {
      if (currentMerge) row = dr > 0 ? currentMerge.endRow : currentMerge.startRow;
      row += dr;
    }
    if (dc !== 0) {
      if (currentMerge) col = dc > 0 ? currentMerge.endColumn : currentMerge.startColumn;
      col += dc;
    }

    const maxRow = bounds.rowCount;
    const maxCol = bounds.columnCount;
    let guard = 0;
    while (guard < 20_000) {
      guard += 1;
      if (row < 0 || col < 0 || row >= maxRow || col >= maxCol) return;
      if (dr !== 0 && getIndexedItem(sheet.rowData, row)?.hd === 1) {
        row += dr;
        continue;
      }
      if (dc !== 0 && getIndexedItem(sheet.columnData, col)?.hd === 1) {
        col += dc;
        continue;
      }
      const canonical = canonicalCell(row, col);
      if (canonical.row !== row && dr !== 0) {
        row = canonical.row;
        continue;
      }
      if (canonical.col !== col && dc !== 0) {
        col = canonical.col;
        continue;
      }
      break;
    }
    if (row < 0 || col < 0 || row >= maxRow || col >= maxCol) return;
    const canonical = canonicalCell(row, col);
    setSelection((previous) =>
      extend
        ? { ...previous, activeRow: canonical.row, activeCol: canonical.col }
        : {
            anchorRow: canonical.row,
            anchorCol: canonical.col,
            activeRow: canonical.row,
            activeCol: canonical.col,
          },
    );
    setLimits((previous) => ({
      rows: Math.max(previous.rows, Math.min(bounds.rowCount, canonical.row + 1)),
      cols: Math.max(previous.cols, Math.min(bounds.columnCount, canonical.col + 1)),
    }));
    ensureCellVisible(canonical.row, canonical.col);
  };

  const beginEdit = (
    row: number,
    col: number,
    initialValue?: string,
    source: EditSource = "cell",
    selectAll = false,
  ) => {
    const canonical = canonicalCell(row, col);
    const startValue =
      initialValue !== undefined
        ? initialValue
        : getCellInputText(getCell(sheet, canonical.row, canonical.col));
    const next: EditingState = {
      sheetId,
      row: canonical.row,
      col: canonical.col,
      value: startValue,
      source,
      selectAll,
    };
    editingRef.current = next;
    setEditing(next);
    setEditNonce((value) => value + 1);
    setSelection({
      anchorRow: canonical.row,
      anchorCol: canonical.col,
      activeRow: canonical.row,
      activeCol: canonical.col,
    });
  };

  const commitEdit = (move?: MoveDirection, refocus = true) => {
    const current = editingRef.current;
    if (!current) return;
    editingRef.current = null;
    setEditing(null);
    const targetSheet = workbook.sheets?.[current.sheetId] ?? sheet;
    const existing = getCellInputText(getCell(targetSheet, current.row, current.col));
    if (current.value !== existing) {
      const input = current.value;
      commitWorkbook((target) => {
        setCellFromInput(target, current.sheetId, current.row, current.col, input);
      });
    }
    if (move) {
      const dr = move === "down" ? 1 : move === "up" ? -1 : 0;
      const dc = move === "right" ? 1 : move === "left" ? -1 : 0;
      moveActive(dr, dc, false);
    }
    if (refocus) focusGrid();
  };

  const cancelEdit = () => {
    if (!editingRef.current) return;
    editingRef.current = null;
    setEditing(null);
    focusGrid();
  };

  const handleEditKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      commitEdit(event.shiftKey ? "up" : "down");
    } else if (event.key === "Tab") {
      event.preventDefault();
      commitEdit(event.shiftKey ? "left" : "right");
    } else if (event.key === "Escape") {
      event.preventDefault();
      cancelEdit();
    }
  };

  const handleEditBlur = () => {
    if (!editingRef.current) return;
    commitEdit(undefined, false);
  };

  const handleFormulaFocus = () => {
    if (editingRef.current) return;
    beginEdit(selection.activeRow, selection.activeCol, undefined, "formula", false);
  };

  const handleFormulaChange = (event: ChangeEvent<HTMLInputElement>) => {
    if (!editingRef.current) {
      beginEdit(selection.activeRow, selection.activeCol, event.target.value, "formula", false);
      return;
    }
    updateEditingValue(event.target.value);
  };

  const handleCellPointerDown = (
    row: number,
    col: number,
    event: PointerEvent<HTMLTableCellElement>,
  ) => {
    if (event.button !== 0 && event.pointerType === "mouse") return;
    if (event.pointerType === "mouse") event.preventDefault();
    if (editingRef.current) commitEdit(undefined, false);
    const canonical = canonicalCell(row, col);

    if (
      event.pointerType !== "mouse" &&
      !event.shiftKey &&
      selection.activeRow === canonical.row &&
      selection.activeCol === canonical.col
    ) {
      beginEdit(canonical.row, canonical.col, undefined, "cell", false);
      return;
    }

    draggingRef.current = event.pointerType === "mouse";
    gridFocusRef.current?.focus({ preventScroll: true });
    setSelection((previous) =>
      event.shiftKey
        ? { ...previous, activeRow: canonical.row, activeCol: canonical.col }
        : {
            anchorRow: canonical.row,
            anchorCol: canonical.col,
            activeRow: canonical.row,
            activeCol: canonical.col,
          },
    );
  };

  const handleCellPointerEnter = (row: number, col: number) => {
    if (!draggingRef.current) return;
    const canonical = canonicalCell(row, col);
    setSelection((previous) => ({
      ...previous,
      activeRow: canonical.row,
      activeCol: canonical.col,
    }));
  };

  const handleCellDoubleClick = (row: number, col: number) => {
    const canonical = canonicalCell(row, col);
    beginEdit(canonical.row, canonical.col, undefined, "cell", false);
  };

  const handleRowHeaderPointerDown = (
    row: number,
    event: PointerEvent<HTMLTableCellElement>,
  ) => {
    if (event.button !== 0 && event.pointerType === "mouse") return;
    if (event.pointerType === "mouse") event.preventDefault();
    if (editingRef.current) commitEdit(undefined, false);
    draggingRef.current = false;
    const canonical = canonicalCell(row, 0);
    const lastCol = Math.max(0, Math.min(bounds.columnCount, colLimit) - 1);
    setSelection({
      anchorRow: canonical.row,
      anchorCol: lastCol,
      activeRow: canonical.row,
      activeCol: 0,
    });
    gridFocusRef.current?.focus({ preventScroll: true });
  };

  const handleColHeaderPointerDown = (
    col: number,
    event: PointerEvent<HTMLTableCellElement>,
  ) => {
    if (event.button !== 0 && event.pointerType === "mouse") return;
    if (event.pointerType === "mouse") event.preventDefault();
    if (editingRef.current) commitEdit(undefined, false);
    draggingRef.current = false;
    const canonical = canonicalCell(0, col);
    const lastRow = Math.max(0, Math.min(bounds.rowCount, rowLimit) - 1);
    setSelection({
      anchorRow: lastRow,
      anchorCol: canonical.col,
      activeRow: 0,
      activeCol: canonical.col,
    });
    gridFocusRef.current?.focus({ preventScroll: true });
  };

  const clearSelection = () => {
    const targets = collectTargets();
    if (targets.length === 0) return;
    commitWorkbook((target) => {
      for (const { row, col } of targets) {
        clearCell(target, sheetId, row, col);
      }
    });
  };

  const handleGridKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (editingRef.current) return;
    const target = event.target as HTMLElement | null;
    if (
      target &&
      target !== event.currentTarget &&
      target.closest("input, textarea, select, button, a, [contenteditable='true']")
    ) {
      return;
    }
    const mod = event.metaKey || event.ctrlKey;
    if (mod) {
      if (event.key.toLowerCase() === "a") {
        event.preventDefault();
        const lastRow = Math.max(0, Math.min(bounds.rowCount, rowLimit) - 1);
        const lastCol = Math.max(0, Math.min(bounds.columnCount, colLimit) - 1);
        setSelection({
          anchorRow: 0,
          anchorCol: 0,
          activeRow: lastRow,
          activeCol: lastCol,
        });
      }
      return;
    }
    switch (event.key) {
      case "ArrowUp":
        event.preventDefault();
        moveActive(-1, 0, event.shiftKey);
        return;
      case "ArrowDown":
        event.preventDefault();
        moveActive(1, 0, event.shiftKey);
        return;
      case "ArrowLeft":
        event.preventDefault();
        moveActive(0, -1, event.shiftKey);
        return;
      case "ArrowRight":
        event.preventDefault();
        moveActive(0, 1, event.shiftKey);
        return;
      case "Enter":
        event.preventDefault();
        moveActive(event.shiftKey ? -1 : 1, 0, false);
        return;
      case "Tab":
        event.preventDefault();
        moveActive(0, event.shiftKey ? -1 : 1, false);
        return;
      case "F2":
        event.preventDefault();
        beginEdit(selection.activeRow, selection.activeCol, undefined, "cell", false);
        return;
      case "Delete":
      case "Backspace":
        event.preventDefault();
        clearSelection();
        return;
      case "Escape":
        event.preventDefault();
        setSelection({
          anchorRow: selection.activeRow,
          anchorCol: selection.activeCol,
          activeRow: selection.activeRow,
          activeCol: selection.activeCol,
        });
        return;
      default:
        break;
    }
    if (event.key.length === 1 && !event.altKey) {
      event.preventDefault();
      beginEdit(selection.activeRow, selection.activeCol, event.key, "cell", false);
    }
  };

  const handleCopy = (event: ClipboardEvent<HTMLDivElement>) => {
    if (editingRef.current) return;
    const target = event.target as HTMLElement | null;
    if (target && target.closest("input, textarea, select")) return;
    const range = selectionBounds(selection);
    const lines: string[] = [];
    for (let r = range.startRow; r <= range.endRow; r += 1) {
      const cells: string[] = [];
      for (let c = range.startColumn; c <= range.endColumn; c += 1) {
        cells.push(evaluator.getDisplayText(sheetId, r, c));
      }
      lines.push(cells.join("\t"));
    }
    event.clipboardData.setData("text/plain", lines.join("\n"));
    event.preventDefault();
  };

  const handlePaste = (event: ClipboardEvent<HTMLDivElement>) => {
    if (editingRef.current) return;
    const target = event.target as HTMLElement | null;
    if (target && target.closest("input, textarea, select")) return;
    const text = event.clipboardData.getData("text/plain");
    if (!text) return;
    event.preventDefault();
    const lines = text.replace(/\r\n?/g, "\n").split("\n");
    if (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
    if (lines.length === 0) return;
    const matrix = lines.map((line) => line.split("\t"));
    const startRow = selection.activeRow;
    const startCol = selection.activeCol;
    const pasteRows = matrix.length;
    const pasteCols = Math.max(1, ...matrix.map((row) => row.length));
    const newRowCount = Math.max(bounds.rowCount, startRow + pasteRows);
    const newColCount = Math.max(bounds.columnCount, startCol + pasteCols);

    commitWorkbook((target) => {
      const targetSheet = getSheetById(target, sheetId);
      if (!targetSheet) return;
      targetSheet.rowCount = newRowCount;
      targetSheet.columnCount = newColCount;
      matrix.forEach((rowValues, rowOffset) => {
        rowValues.forEach((value, colOffset) => {
          const r = startRow + rowOffset;
          const c = startCol + colOffset;
          if (r >= newRowCount || c >= newColCount) return;
          setCellFromInput(target, sheetId, r, c, value);
        });
      });
    });
    setLimits((previous) => ({
      rows: Math.max(previous.rows, Math.min(newRowCount, startRow + pasteRows)),
      cols: Math.max(previous.cols, Math.min(newColCount, startCol + pasteCols)),
    }));
  };

  const updateNumberFormat = (pattern: string) => {
    const targets = collectTargets();
    if (targets.length === 0) return;
    commitWorkbook((target) => {
      const targetSheet = getSheetById(target, sheetId);
      if (!targetSheet) return;
      updateCellStyles(target, sheetId, targets, (style) => {
        if (!pattern) delete style.n;
        else style.n = { pattern };
      });
      for (const { row, col } of targets) {
        const cell = getCell(targetSheet, row, col);
        if (cell?.n) {
          const copy = { ...cell };
          delete copy.n;
          const hasContent =
            copy.v !== undefined ||
            copy.f !== undefined ||
            copy.p !== undefined ||
            copy.s !== undefined;
          setCellRaw(targetSheet, row, col, hasContent ? copy : null);
        }
      }
    });
  };

  const clearFormatting = () => {
    const targets = collectTargets();
    if (targets.length === 0) return;
    commitWorkbook((target) => {
      const targetSheet = getSheetById(target, sheetId);
      if (!targetSheet) return;
      for (const { row, col } of targets) {
        const cell = getCell(targetSheet, row, col);
        if (!cell) continue;
        const copy: ExcelLiteCell = { ...cell };
        delete copy.s;
        delete copy.n;
        const hasContent =
          copy.v !== undefined || copy.f !== undefined || copy.p !== undefined;
        setCellRaw(targetSheet, row, col, hasContent ? copy : null);
      }
    });
  };

  const toggleMerge = () => {
    const range = selectionBounds(selection);
    const isSingle =
      range.startRow === range.endRow && range.startColumn === range.endColumn;
    const mergeEntry = mergeLookup.get(`${selection.activeRow}:${selection.activeCol}`);
    if (isSingle) {
      if (!mergeEntry) return;
      const targetRange = mergeEntry.merge;
      commitWorkbook((target) => {
        const targetSheet = getSheetById(target, sheetId);
        if (!targetSheet) return;
        targetSheet.mergeData = (targetSheet.mergeData ?? []).filter(
          (merge) =>
            !(
              merge.startRow === targetRange.startRow &&
              merge.startColumn === targetRange.startColumn &&
              merge.endRow === targetRange.endRow &&
              merge.endColumn === targetRange.endColumn
            ),
        );
      });
      return;
    }
    commitWorkbook((target) => {
      const targetSheet = getSheetById(target, sheetId);
      if (!targetSheet) return;
      const overlaps = (merge: { startRow: number; endRow: number; startColumn: number; endColumn: number }) =>
        !(
          merge.endRow < range.startRow ||
          merge.startRow > range.endRow ||
          merge.endColumn < range.startColumn ||
          merge.startColumn > range.endColumn
        );
      targetSheet.mergeData = [
        ...(targetSheet.mergeData ?? []).filter((merge) => !overlaps(merge)),
        {
          startRow: range.startRow,
          startColumn: range.startColumn,
          endRow: range.endRow,
          endColumn: range.endColumn,
        },
      ];
    });
    setSelection({
      anchorRow: range.startRow,
      anchorCol: range.startColumn,
      activeRow: range.startRow,
      activeCol: range.startColumn,
    });
  };

  const toggleFreeze = () => {
    const currentRow = selection.activeRow;
    const currentCol = selection.activeCol;
    const currentlyFrozen =
      (sheet.freeze?.ySplit ?? 0) > 0 || (sheet.freeze?.xSplit ?? 0) > 0;
    const nextX = currentlyFrozen ? 0 : currentRow === 0 && currentCol === 0 ? 0 : currentCol;
    const nextY = currentlyFrozen ? 0 : currentRow === 0 && currentCol === 0 ? 1 : currentRow;
    commitWorkbook((target) => {
      const targetSheet = getSheetById(target, sheetId);
      if (!targetSheet) return;
      targetSheet.freeze = {
        ...(targetSheet.freeze ?? {}),
        xSplit: nextX,
        ySplit: nextY,
        startRow: 0,
        startColumn: 0,
      };
    });
  };

  const switchSheet = (nextSheetId: string) => {
    if (nextSheetId === sheetId) return;
    if (editingRef.current) commitEdit(undefined, false);
    setActiveSheetId(nextSheetId);
    setSelectionState({ sheetId: nextSheetId, selection: DEFAULT_SELECTION });
    focusGrid();
  };

  const addNewSheet = () => {
    if (editingRef.current) commitEdit(undefined, false);
    let addedId = "";
    commitWorkbook((target) => {
      addedId = addSheet(target);
    });
    if (addedId) {
      setActiveSheetId(addedId);
      setSelectionState({ sheetId: addedId, selection: DEFAULT_SELECTION });
      focusGrid();
    }
  };

  const removeActiveSheet = async () => {
    if (orderedSheets.length <= 1) return;
    if (editingRef.current) commitEdit(undefined, false);
    const ok = await confirm({
      title: `Delete sheet "${sheet.name ?? "Sheet"}"?`,
      message:
        "Deleting a sheet removes it from the workbook in this file. Save your changes to commit it to GitHub.",
      confirmLabel: "Delete sheet",
      cancelLabel: "Cancel",
      danger: true,
    });
    if (!ok) return;
    const fallback = orderedSheets.find((candidate) => candidate.id !== sheetId)?.id ?? "";
    commitWorkbook((target) => {
      deleteSheet(target, sheetId);
    });
    if (fallback) {
      setActiveSheetId(fallback);
      setSelectionState({ sheetId: fallback, selection: DEFAULT_SELECTION });
    }
  };

  const beginRename = (targetSheetId: string, currentName: string) => {
    setRename({ sheetId: targetSheetId, value: currentName });
    requestAnimationFrame(() => {
      renameInputRef.current?.focus();
      renameInputRef.current?.select();
    });
  };

  const cancelRename = () => {
    setRename(null);
  };

  const commitRename = () => {
    const current = renameRef.current;
    if (!current) return;
    renameRef.current = null;
    setRenameState(null);
    const trimmed = current.value.trim();
    const sheetToRename = workbook.sheets?.[current.sheetId];
    if (!sheetToRename || !trimmed || trimmed === (sheetToRename.name ?? "")) return;
    const duplicate = orderedSheets.some(
      (candidate) =>
        candidate.id !== current.sheetId &&
        (candidate.name ?? "").trim().toLowerCase() === trimmed.toLowerCase(),
    );
    if (duplicate) {
      addToast(`A sheet named "${trimmed}" already exists.`, "error");
      return;
    }
    commitWorkbook((target) => {
      renameSheet(target, current.sheetId, trimmed);
    });
  };

  const handleRenameKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      commitRename();
    } else if (event.key === "Escape") {
      event.preventDefault();
      cancelRename();
    }
  };

  const range = selectionBounds(selection);
  const nameBoxLabel =
    range.startRow === range.endRow && range.startColumn === range.endColumn
      ? cellRef(selection.activeRow, selection.activeCol)
      : `${cellRef(range.startRow, range.startColumn)}:${cellRef(range.endRow, range.endColumn)}`;
  const formulaValue = activeEditing
    ? activeEditing.value
    : getCellInputText(activeCell);
  const isMergedActive = Boolean(
    mergeLookup.get(`${selection.activeRow}:${selection.activeCol}`)?.anchor,
  );
  const selectionIsSingle =
    range.startRow === range.endRow && range.startColumn === range.endColumn;
  const frozen =
    (sheet.freeze?.ySplit ?? 0) > 0 || (sheet.freeze?.xSplit ?? 0) > 0;
  const gridEditing: GridEditing | null = activeEditing
    ? {
        row: activeEditing.row,
        col: activeEditing.col,
        value: activeEditing.value,
        source: activeEditing.source,
        inputRef: editInputRef,
        onChange: updateEditingValue,
        onBlur: handleEditBlur,
        onKeyDown: handleEditKeyDown,
      }
    : null;

  const activeFontSize =
    typeof activeStyle?.fs === "number" && activeStyle.fs > 0 ? activeStyle.fs : 10;
  const fontSizeOptions = FONT_SIZES.includes(activeFontSize)
    ? FONT_SIZES
    : [...FONT_SIZES, activeFontSize].sort((a, b) => a - b);
  const hasCustomNumberFormat =
    activePattern !== "" && !NUMBER_FORMATS.some((format) => format.value === activePattern);

  return (
    <div
      className="ow-sheet-editor"
      data-ow-sheet-editor="true"
      data-sheet-id={sheetId}
      data-ow-sheet-path={path}
    >
      <div className="ow-sheet-formula-bar">
        <div className="ow-sheet-name-box" title="Active cell or selected range">
          {nameBoxLabel}
        </div>
        <span className="ow-sheet-fx" aria-hidden="true">
          fx
        </span>
        <input
          ref={formulaInputRef}
          className="ow-sheet-formula-input"
          value={formulaValue}
          onFocus={handleFormulaFocus}
          onChange={handleFormulaChange}
          onBlur={handleEditBlur}
          onKeyDown={handleEditKeyDown}
          spellCheck={false}
          autoComplete="off"
          autoCapitalize="off"
          placeholder="Enter a value or formula, e.g. =SUM(A1:A5)"
          aria-label="Formula bar"
          data-ow-formula-input="true"
        />
      </div>

      <div className="ow-sheet-format-bar" role="toolbar" aria-label="Spreadsheet formatting">
        <div className="ow-sheet-tool-group">
          <button
            type="button"
            className={cn("ow-sheet-tool-btn", activeStyle?.bl === 1 && "is-active")}
            onClick={() =>
              applyStyle((style) => {
                if (style.bl === 1) delete style.bl;
                else style.bl = 1;
              })
            }
            title="Bold"
            aria-label="Bold"
            aria-pressed={activeStyle?.bl === 1}
            data-ow-tool="bold"
          >
            <Bold className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            className={cn("ow-sheet-tool-btn", activeStyle?.it === 1 && "is-active")}
            onClick={() =>
              applyStyle((style) => {
                if (style.it === 1) delete style.it;
                else style.it = 1;
              })
            }
            title="Italic"
            aria-label="Italic"
            aria-pressed={activeStyle?.it === 1}
            data-ow-tool="italic"
          >
            <Italic className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            className={cn(
              "ow-sheet-tool-btn",
              activeStyle?.ul !== undefined &&
                activeStyle.ul !== null &&
                (typeof activeStyle.ul === "number"
                  ? activeStyle.ul === 1
                  : activeStyle.ul.s === 1) &&
                "is-active",
            )}
            onClick={() =>
              applyStyle((style) => {
                const underlineOn =
                  typeof style.ul === "number"
                    ? style.ul === 1
                    : Boolean(style.ul && style.ul.s === 1);
                if (underlineOn) delete style.ul;
                else style.ul = { s: 1 };
              })
            }
            title="Underline"
            aria-label="Underline"
            data-ow-tool="underline"
          >
            <Underline className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            className={cn(
              "ow-sheet-tool-btn",
              activeStyle?.st !== undefined &&
                activeStyle.st !== null &&
                (typeof activeStyle.st === "number"
                  ? activeStyle.st === 1
                  : activeStyle.st.s === 1) &&
                "is-active",
            )}
            onClick={() =>
              applyStyle((style) => {
                const strikeOn =
                  typeof style.st === "number"
                    ? style.st === 1
                    : Boolean(style.st && style.st.s === 1);
                if (strikeOn) delete style.st;
                else style.st = { s: 1 };
              })
            }
            title="Strikethrough"
            aria-label="Strikethrough"
            data-ow-tool="strikethrough"
          >
            <Strikethrough className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="ow-sheet-tool-group">
          <select
            className="ow-sheet-select"
            value={String(activeFontSize)}
            onChange={(event) => {
              const size = Number(event.target.value);
              if (!Number.isFinite(size) || size <= 0) return;
              applyStyle((style) => {
                style.fs = Math.min(200, Math.max(6, size));
              });
            }}
            title="Font size"
            aria-label="Font size"
            data-ow-tool="font-size"
          >
            {fontSizeOptions.map((size) => (
              <option key={size} value={String(size)}>
                {size}
              </option>
            ))}
          </select>
          <select
            className="ow-sheet-select ow-sheet-select-format"
            value={activePattern}
            onChange={(event) => updateNumberFormat(event.target.value)}
            title="Number format"
            aria-label="Number format"
            data-ow-tool="number-format"
          >
            {NUMBER_FORMATS.map((format) => (
              <option key={format.value || "general"} value={format.value}>
                {format.label}
              </option>
            ))}
            {hasCustomNumberFormat && (
              <option value={activePattern}>{activePattern}</option>
            )}
          </select>
        </div>

        <div className="ow-sheet-tool-group">
          <label
            className="ow-sheet-color-control"
            title="Text color"
            data-ow-tool="text-color"
          >
            <Baseline className="h-3.5 w-3.5" />
            <input
              type="color"
              className="ow-sheet-color-input"
              value={colorInputValue(activeStyle?.cl, "#dadada")}
              onChange={(event) => {
                const color = event.target.value;
                applyStyle((style) => {
                  style.cl = { rgb: color };
                });
              }}
              aria-label="Text color"
            />
          </label>
          <label
            className="ow-sheet-color-control"
            title="Fill color"
            data-ow-tool="fill-color"
          >
            <PaintBucket className="h-3.5 w-3.5" />
            <input
              type="color"
              className="ow-sheet-color-input"
              value={colorInputValue(activeStyle?.bg, "#1e1e1e")}
              onChange={(event) => {
                const color = event.target.value;
                applyStyle((style) => {
                  style.bg = { rgb: color };
                });
              }}
              aria-label="Fill color"
            />
          </label>
        </div>

        <div className="ow-sheet-tool-group">
          <button
            type="button"
            className={cn("ow-sheet-tool-btn", activeStyle?.ht === 1 && "is-active")}
            onClick={() =>
              applyStyle((style) => {
                style.ht = 1;
              })
            }
            title="Align left"
            aria-label="Align left"
            data-ow-tool="align-left"
          >
            <AlignLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            className={cn("ow-sheet-tool-btn", activeStyle?.ht === 2 && "is-active")}
            onClick={() =>
              applyStyle((style) => {
                style.ht = 2;
              })
            }
            title="Align center"
            aria-label="Align center"
            data-ow-tool="align-center"
          >
            <AlignCenter className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            className={cn("ow-sheet-tool-btn", activeStyle?.ht === 3 && "is-active")}
            onClick={() =>
              applyStyle((style) => {
                style.ht = 3;
              })
            }
            title="Align right"
            aria-label="Align right"
            data-ow-tool="align-right"
          >
            <AlignRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="ow-sheet-tool-group">
          <button
            type="button"
            className="ow-sheet-tool-btn"
            disabled={selectionIsSingle && !isMergedActive}
            onClick={toggleMerge}
            title={selectionIsSingle ? "Unmerge cells" : "Merge selected cells"}
            aria-label={selectionIsSingle ? "Unmerge cells" : "Merge cells"}
            data-ow-tool="merge"
          >
            {selectionIsSingle ? (
              <SplitSquareHorizontal className="h-3.5 w-3.5" />
            ) : (
              <Merge className="h-3.5 w-3.5" />
            )}
          </button>
          <button
            type="button"
            className="ow-sheet-tool-btn"
            onClick={() =>
              applyStyle((style) => {
                style.bd = {
                  ...(style.bd ?? {}),
                  t: { s: 1, cl: { rgb: "#8a8a8a" } },
                  r: { s: 1, cl: { rgb: "#8a8a8a" } },
                  b: { s: 1, cl: { rgb: "#8a8a8a" } },
                  l: { s: 1, cl: { rgb: "#8a8a8a" } },
                };
              })
            }
            title="Add cell borders"
            aria-label="Add cell borders"
            data-ow-tool="borders"
          >
            <Grid3X3 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            className={cn("ow-sheet-tool-btn", frozen && "is-active")}
            onClick={toggleFreeze}
            title={
              frozen
                ? "Remove frozen panes"
                : "Freeze rows above and columns left of the active cell (or first row at A1)"
            }
            aria-label={frozen ? "Unfreeze panes" : "Freeze panes"}
            aria-pressed={frozen}
            data-ow-tool="freeze"
          >
            <Snowflake className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            className="ow-sheet-tool-btn"
            onClick={clearFormatting}
            title="Clear formatting in selection"
            aria-label="Clear formatting"
            data-ow-tool="clear-format"
          >
            <Eraser className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div
        ref={gridFocusRef}
        className="ow-sheet-grid-scroll"
        tabIndex={0}
        role="application"
        aria-label={`Spreadsheet ${sheet.name ?? "Sheet"}`}
        onKeyDown={handleGridKeyDown}
        onCopy={handleCopy}
        onPaste={handlePaste}
      >
        <SpreadsheetGrid
          workbook={workbook}
          sheet={sheet}
          evaluator={evaluator}
          rowLimit={rowLimit}
          colLimit={colLimit}
          interactive
          selection={selection}
          editing={gridEditing}
          onCellPointerDown={handleCellPointerDown}
          onCellPointerEnter={handleCellPointerEnter}
          onCellDoubleClick={handleCellDoubleClick}
          onRowHeaderPointerDown={handleRowHeaderPointerDown}
          onColHeaderPointerDown={handleColHeaderPointerDown}
          ariaLabel={`Excel Lite sheet ${sheet.name ?? "Sheet"}`}
        />
        {(rowLimit < bounds.rowCount || colLimit < bounds.columnCount) && (
          <div className="ow-sheet-more">
            <span>
              Showing {Math.min(rowLimit, bounds.rowCount)} of {bounds.rowCount} rows ·{" "}
              {Math.min(colLimit, bounds.columnCount)} of {bounds.columnCount} columns
            </span>
            {rowLimit < bounds.rowCount && (
              <button
                type="button"
                className="ow-sheet-more-btn"
                onClick={() =>
                  setLimits((previous) => ({
                    rows: Math.min(bounds.rowCount, previous.rows + 100),
                    cols: previous.cols,
                  }))
                }
              >
                Show more rows
              </button>
            )}
            {colLimit < bounds.columnCount && (
              <button
                type="button"
                className="ow-sheet-more-btn"
                onClick={() =>
                  setLimits((previous) => ({
                    rows: previous.rows,
                    cols: Math.min(bounds.columnCount, previous.cols + 26),
                  }))
                }
              >
                Show more columns
              </button>
            )}
          </div>
        )}
      </div>

      <div className="ow-sheet-tabbar">
        <div className="ow-sheet-tabs" role="tablist" aria-label="Workbook sheets">
          {orderedSheets.map((candidate) => {
            const candidateId = candidate.id ?? "";
            const active = candidateId === sheetId;
            const renaming = renameState?.sheetId === candidateId;
            if (renaming) {
              return (
                <div key={candidateId} className="ow-sheet-tab is-renaming">
                  <input
                    ref={renameInputRef}
                    className="ow-sheet-rename-input"
                    value={renameState.value}
                    onChange={(event) =>
                      setRename({ sheetId: candidateId, value: event.target.value })
                    }
                    onKeyDown={handleRenameKeyDown}
                    onBlur={commitRename}
                    spellCheck={false}
                    autoComplete="off"
                    aria-label="Sheet name"
                    data-ow-sheet-rename-input="true"
                  />
                  <button
                    type="button"
                    className="ow-sheet-tab-icon"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={commitRename}
                    title="Save sheet name"
                    aria-label="Save sheet name"
                  >
                    <Check className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    className="ow-sheet-tab-icon"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={cancelRename}
                    title="Cancel rename"
                    aria-label="Cancel rename"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              );
            }
            return (
              <button
                key={candidateId}
                type="button"
                role="tab"
                aria-selected={active}
                className={cn("ow-sheet-tab", active && "is-active")}
                onClick={() => switchSheet(candidateId)}
                onDoubleClick={() =>
                  beginRename(candidateId, candidate.name ?? "Sheet")
                }
                title={`${candidate.name ?? "Sheet"} — double-click to rename`}
                data-ow-sheet-tab={candidateId}
              >
                {candidate.tabColor && (
                  <span
                    className="ow-sheet-tab-color"
                    style={{ backgroundColor: candidate.tabColor }}
                    aria-hidden="true"
                  />
                )}
                <span className="truncate">{candidate.name ?? "Sheet"}</span>
              </button>
            );
          })}
        </div>
        <div className="ow-sheet-tab-actions">
          <button
            type="button"
            className="ow-sheet-tab-action"
            onClick={addNewSheet}
            title="Add sheet"
            aria-label="Add sheet"
            data-ow-add-sheet="true"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            className="ow-sheet-tab-action"
            onClick={() => beginRename(sheetId, sheet.name ?? "Sheet")}
            title="Rename current sheet"
            aria-label="Rename current sheet"
            data-ow-rename-sheet="true"
          >
            <Pencil className="h-3 w-3" />
          </button>
          <button
            type="button"
            className="ow-sheet-tab-action ow-sheet-tab-action-danger"
            onClick={() => void removeActiveSheet()}
            disabled={orderedSheets.length <= 1}
            title={
              orderedSheets.length <= 1
                ? "A workbook needs at least one sheet"
                : "Delete current sheet"
            }
            aria-label="Delete current sheet"
            data-ow-delete-sheet="true"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        </div>
      </div>
    </div>
  );
}

