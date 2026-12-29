"use client";

import {
  useMemo,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
} from "react";
import {
  buildMergeLookup,
  cellCssStyle,
  getColumnWidth,
  getEffectiveCellStyle,
  getIndexedItem,
  getRowHeight,
  isFormulaError,
  type ExcelLiteSheet,
  type ExcelLiteWorkbook,
  type WorkbookEvaluator,
} from "@/lib/excellite";
import { columnIndexToLetters } from "@/lib/excellite-formula";
import { cn } from "@/lib/utils";

export interface GridSelection {
  anchorRow: number;
  anchorCol: number;
  activeRow: number;
  activeCol: number;
}

export interface GridEditing {
  row: number;
  col: number;
  value: string;
  source: "cell" | "formula";
  inputRef: RefObject<HTMLInputElement | null>;
  onChange: (value: string) => void;
  onBlur: () => void;
  onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
}

interface SpreadsheetGridProps {
  workbook: ExcelLiteWorkbook;
  sheet: ExcelLiteSheet;
  evaluator: WorkbookEvaluator;
  /** Maximum row/column indexes (inclusive bounds are `< rowLimit`/`< colLimit`). */
  rowLimit: number;
  colLimit: number;
  interactive?: boolean;
  selection?: GridSelection | null;
  editing?: GridEditing | null;
  onCellPointerDown?: (row: number, col: number, event: PointerEvent<HTMLTableCellElement>) => void;
  onCellPointerEnter?: (row: number, col: number) => void;
  onCellDoubleClick?: (row: number, col: number) => void;
  onRowHeaderPointerDown?: (row: number, event: PointerEvent<HTMLTableCellElement>) => void;
  onColHeaderPointerDown?: (col: number, event: PointerEvent<HTMLTableCellElement>) => void;
  tableRef?: RefObject<HTMLTableElement | null>;
  ariaLabel?: string;
}

function cellRef(row: number, col: number): string {
  return `${columnIndexToLetters(col)}${row + 1}`;
}

/**
 * Shared spreadsheet table renderer used by both the editable Excel Lite
 * viewer and the read-only inline `sheet` preview. Handles styles, merged
 * cells, hidden rows/columns, variable row heights/column widths, frozen panes
 * and optional selection/inline editing.
 */
export function SpreadsheetGrid({
  workbook,
  sheet,
  evaluator,
  rowLimit,
  colLimit,
  interactive = false,
  selection = null,
  editing = null,
  onCellPointerDown,
  onCellPointerEnter,
  onCellDoubleClick,
  onRowHeaderPointerDown,
  onColHeaderPointerDown,
  tableRef,
  ariaLabel = "Spreadsheet grid",
}: SpreadsheetGridProps) {
  const sheetId = sheet.id ?? "";

  const layout = useMemo(() => {
    const rows: number[] = [];
    const maxRow = Math.min(rowLimit, Math.max(sheet.rowCount ?? 0, 0));
    for (let r = 0; r < maxRow; r += 1) {
      if (getIndexedItem(sheet.rowData, r)?.hd === 1) continue;
      rows.push(r);
    }
    const cols: number[] = [];
    const maxCol = Math.min(colLimit, Math.max(sheet.columnCount ?? 0, 0));
    for (let c = 0; c < maxCol; c += 1) {
      if (getIndexedItem(sheet.columnData, c)?.hd === 1) continue;
      cols.push(c);
    }

    const rowHeights = rows.map((r) => {
      const height = getRowHeight(sheet, r);
      return Math.max(16, Number.isFinite(height) && height > 0 ? height : 25);
    });
    const colWidths = cols.map((c) => {
      const width = getColumnWidth(sheet, c);
      return Math.max(24, Number.isFinite(width) && width > 0 ? width : 100);
    });

    const rowHeaderWidth = Math.max(34, sheet.rowHeader?.width ?? 46);
    const colHeaderHeight = Math.max(20, sheet.columnHeader?.height ?? 22);
    const xSplit = Math.max(0, Math.floor(sheet.freeze?.xSplit ?? 0));
    const ySplit = Math.max(0, Math.floor(sheet.freeze?.ySplit ?? 0));

    const frozenRowTops = new Map<number, number>();
    let rowOffset = 0;
    rows.forEach((row, index) => {
      if (row < ySplit) {
        frozenRowTops.set(index, colHeaderHeight + rowOffset);
        rowOffset += rowHeights[index] ?? 25;
      }
    });
    const frozenColLefts = new Map<number, number>();
    let colOffset = 0;
    cols.forEach((col, index) => {
      if (col < xSplit) {
        frozenColLefts.set(index, rowHeaderWidth + colOffset);
        colOffset += colWidths[index] ?? 100;
      }
    });

    const rowIndexMap = new Map<number, number>();
    rows.forEach((row, index) => rowIndexMap.set(row, index));
    const colIndexMap = new Map<number, number>();
    cols.forEach((col, index) => colIndexMap.set(col, index));

    const merges = buildMergeLookup(sheet);
    const totalWidth = rowHeaderWidth + colWidths.reduce((sum, width) => sum + width, 0);

    return {
      rows,
      cols,
      rowHeights,
      colWidths,
      rowHeaderWidth,
      colHeaderHeight,
      xSplit,
      ySplit,
      frozenRowTops,
      frozenColLefts,
      rowIndexMap,
      colIndexMap,
      merges,
      totalWidth,
    };
  }, [sheet, rowLimit, colLimit]);

  const {
    rows,
    cols,
    rowHeights,
    colWidths,
    rowHeaderWidth,
    colHeaderHeight,
    frozenRowTops,
    frozenColLefts,
    rowIndexMap,
    colIndexMap,
    merges,
    totalWidth,
  } = layout;

  const selectionBounds = useMemo(() => {
    if (!interactive || !selection) return null;
    return {
      top: Math.min(selection.anchorRow, selection.activeRow),
      bottom: Math.max(selection.anchorRow, selection.activeRow),
      left: Math.min(selection.anchorCol, selection.activeCol),
      right: Math.max(selection.anchorCol, selection.activeCol),
    };
  }, [interactive, selection]);

  const activeRow = selection?.activeRow ?? -1;
  const activeCol = selection?.activeCol ?? -1;
  const noGridlines = sheet.showGridlines === 0;

  return (
    <table
      ref={tableRef}
      className={cn("ow-sheet-table", noGridlines && "no-gridlines", interactive && "is-interactive")}
      style={{ width: totalWidth }}
      data-ow-sheet-grid={sheetId}
      aria-label={ariaLabel}
      role="grid"
    >
      <colgroup>
        <col style={{ width: rowHeaderWidth }} />
        {cols.map((col, index) => (
          <col key={col} style={{ width: colWidths[index] }} />
        ))}
      </colgroup>
      <thead>
        <tr style={{ height: colHeaderHeight }}>
          <th
            className="ow-sheet-corner"
            style={{ width: rowHeaderWidth, height: colHeaderHeight }}
            aria-label="Select all cells"
            scope="col"
          />
          {cols.map((col, index) => {
            const frozenLeft = frozenColLefts.get(index);
            const selected =
              selectionBounds !== null &&
              col >= selectionBounds.left &&
              col <= selectionBounds.right;
            return (
              <th
                key={col}
                scope="col"
                className={cn("ow-sheet-colhead", selected && "is-highlighted")}
                style={{
                  width: colWidths[index],
                  height: colHeaderHeight,
                  ...(frozenLeft !== undefined
                    ? { position: "sticky", top: 0, left: frozenLeft, zIndex: 16 }
                    : {}),
                }}
                data-ow-col={col}
                data-ow-col-header={columnIndexToLetters(col)}
                onPointerDown={
                  interactive && onColHeaderPointerDown
                    ? (event) => onColHeaderPointerDown(col, event)
                    : undefined
                }
              >
                {columnIndexToLetters(col)}
              </th>
            );
          })}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, rowIndex) => {
          const rowHeight = rowHeights[rowIndex] ?? 25;
          const frozenTop = frozenRowTops.get(rowIndex);
          const rowSelected =
            selectionBounds !== null &&
            row >= selectionBounds.top &&
            row <= selectionBounds.bottom;
          return (
            <tr key={row} style={{ height: rowHeight }}>
              <th
                scope="row"
                className={cn("ow-sheet-rowhead", rowSelected && "is-highlighted")}
                style={{
                  width: rowHeaderWidth,
                  height: rowHeight,
                  ...(frozenTop !== undefined
                    ? { position: "sticky", left: 0, top: frozenTop, zIndex: 15 }
                    : {}),
                }}
                data-ow-row={row}
                onPointerDown={
                  interactive && onRowHeaderPointerDown
                    ? (event) => onRowHeaderPointerDown(row, event)
                    : undefined
                }
              >
                {row + 1}
              </th>
              {cols.map((col, colIndex) => {
                const mergeEntry = merges.get(`${row}:${col}`);
                if (mergeEntry && !mergeEntry.anchor) return null;

                let rowSpan = 1;
                let colSpan = 1;
                if (mergeEntry?.anchor) {
                  const merge = mergeEntry.merge;
                  if (merge.startRow === row && merge.startColumn === col) {
                    rowSpan = 0;
                    for (let r = row; r <= merge.endRow; r += 1) {
                      if (rowIndexMap.has(r)) rowSpan += 1;
                    }
                    colSpan = 0;
                    for (let c = col; c <= merge.endColumn; c += 1) {
                      if (colIndexMap.has(c)) colSpan += 1;
                    }
                    if (rowSpan < 1) rowSpan = 1;
                    if (colSpan < 1) colSpan = 1;
                  } else {
                    return null;
                  }
                }

                const value = evaluator.evaluateCell(sheetId, row, col);
                const text = value === null ? "" : evaluator.getDisplayText(sheetId, row, col);
                const css = cellCssStyle(workbook, sheet, row, col);
                const effectiveStyle = getEffectiveCellStyle(workbook, sheet, row, col);
                const style: CSSProperties = { ...css };

                if (!style.textAlign) {
                  if (typeof value === "number") style.textAlign = "right";
                  else if (typeof value === "boolean" || isFormulaError(value)) {
                    style.textAlign = "center";
                  } else {
                    style.textAlign = "left";
                  }
                }
                if (effectiveStyle?.tb === 3) {
                  style.whiteSpace = "pre-wrap";
                  style.wordBreak = "break-word";
                }

                const frozenTop = frozenRowTops.get(rowIndex);
                const frozenLeft = frozenColLefts.get(colIndex);
                const sticky = frozenTop !== undefined || frozenLeft !== undefined;
                if (sticky) {
                  style.position = "sticky";
                  if (frozenTop !== undefined) style.top = frozenTop;
                  if (frozenLeft !== undefined) style.left = frozenLeft;
                  style.zIndex = frozenTop !== undefined && frozenLeft !== undefined ? 6 : 5;
                }

                const inSelection =
                  selectionBounds !== null &&
                  row >= selectionBounds.top &&
                  row <= selectionBounds.bottom &&
                  col >= selectionBounds.left &&
                  col <= selectionBounds.right;
                const isActive =
                  interactive &&
                  selection !== null &&
                  row === activeRow &&
                  col === activeCol;
                const isEditingCell =
                  editing !== null &&
                  editing.source === "cell" &&
                  editing.row === row &&
                  editing.col === col;

                return (
                  <td
                    key={col}
                    className={cn(
                      "ow-sheet-cell",
                      inSelection && "is-selected",
                      isActive && "is-active",
                      mergeEntry?.anchor && rowSpan * colSpan > 1 && "is-merged",
                      isFormulaError(value) && "is-error",
                    )}
                    style={style}
                    rowSpan={rowSpan > 1 ? rowSpan : undefined}
                    colSpan={colSpan > 1 ? colSpan : undefined}
                    data-ow-cell={cellRef(row, col)}
                    data-ow-row-index={row}
                    data-ow-col-index={col}
                    role="gridcell"
                    aria-selected={inSelection || undefined}
                    onPointerDown={
                      interactive && onCellPointerDown
                        ? (event) => onCellPointerDown(row, col, event)
                        : undefined
                    }
                    onPointerEnter={
                      interactive && onCellPointerEnter
                        ? () => onCellPointerEnter(row, col)
                        : undefined
                    }
                    onDoubleClick={
                      interactive && onCellDoubleClick
                        ? (event) => {
                            event.preventDefault();
                            onCellDoubleClick(row, col);
                          }
                        : undefined
                    }
                  >
                    {isEditingCell && editing ? (
                      <input
                        ref={editing.inputRef}
                        className="ow-sheet-cell-input"
                        value={editing.value}
                        onChange={(event) => editing.onChange(event.target.value)}
                        onBlur={editing.onBlur}
                        onKeyDown={editing.onKeyDown}
                        onPointerDown={(event) => event.stopPropagation()}
                        onDoubleClick={(event) => event.stopPropagation()}
                        spellCheck={false}
                        autoComplete="off"
                        autoCapitalize="off"
                        aria-label={`Edit cell ${cellRef(row, col)}`}
                        data-ow-cell-input={cellRef(row, col)}
                      />
                    ) : text.length > 0 ? (
                      text
                    ) : (
                      ""
                    )}
                  </td>
                );
              })}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
