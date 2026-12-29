"use client";

import { useMemo, useState } from "react";
import {
  createWorkbookEvaluator,
  getOrderedSheets,
  getSheetRenderBounds,
  normalizeWorkbook,
  type ExcelLiteWorkbook,
} from "@/lib/excellite";
import { cn } from "@/lib/utils";
import { SpreadsheetGrid } from "./SpreadsheetGrid";

interface SpreadsheetPreviewProps {
  /** Raw JSON inside a `sheet` fenced code block. */
  source: string;
  currentPath?: string;
  className?: string;
}

const MAX_PREVIEW_ROWS = 120;
const MAX_PREVIEW_COLS = 30;

type PreviewParseResult =
  | { ok: true; workbook: ExcelLiteWorkbook }
  | { ok: false; error: string };

function parsePreviewWorkbook(source: string, currentPath?: string): PreviewParseResult {
  const trimmed = source.trim();
  if (!trimmed) return { ok: false, error: "The sheet block is empty." };
  let raw: unknown;
  try {
    raw = JSON.parse(trimmed);
  } catch (error) {
    return {
      ok: false,
      error: `Invalid JSON: ${error instanceof Error ? error.message : "could not parse workbook data"}`,
    };
  }
  try {
    return { ok: true, workbook: normalizeWorkbook(raw, currentPath ?? "workbook") };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Invalid workbook data.",
    };
  }
}

/**
 * Read-only renderer for Excel Lite `sheet` fenced code blocks inside notes.
 * Full `.sheet.md` / `.univer.md` files open in the editable spreadsheet view
 * instead; this component renders embedded blocks with the same styles,
 * formulas, merges, frozen panes and multi-sheet tabs.
 */
export function SpreadsheetPreview({ source, currentPath, className }: SpreadsheetPreviewProps) {
  const parsed = useMemo(() => parsePreviewWorkbook(source, currentPath), [source, currentPath]);
  if (!parsed.ok) {
    return (
      <div className="ow-sheet-preview-error" role="note" data-ow-sheet-preview-error="true">
        <strong>Excel Lite: cannot render this sheet</strong>
        <p>{parsed.error}</p>
      </div>
    );
  }
  return <SpreadsheetPreviewWorkbook workbook={parsed.workbook} className={className} />;
}

function SpreadsheetPreviewWorkbook({
  workbook,
  className,
}: {
  workbook: ExcelLiteWorkbook;
  className?: string;
}) {
  const [pinnedSheetId, setPinnedSheetId] = useState<string | null>(null);
  const orderedSheets = useMemo(() => getOrderedSheets(workbook), [workbook]);
  const evaluator = useMemo(() => createWorkbookEvaluator(workbook), [workbook]);
  const activeSheet =
    (pinnedSheetId ? workbook.sheets?.[pinnedSheetId] : undefined) ?? orderedSheets[0];

  if (!activeSheet) {
    return (
      <div className="ow-sheet-preview-error" role="note" data-ow-sheet-preview-error="true">
        <strong>Excel Lite: cannot render this sheet</strong>
        <p>This workbook does not contain any sheets.</p>
      </div>
    );
  }

  const bounds = getSheetRenderBounds(activeSheet);
  const desiredRows = Math.max(10, bounds.usedRow + 2);
  const desiredCols = Math.max(6, bounds.usedCol + 2);
  const rowLimit = Math.min(bounds.rowCount, desiredRows, MAX_PREVIEW_ROWS);
  const colLimit = Math.min(bounds.columnCount, desiredCols, MAX_PREVIEW_COLS);
  const truncated = bounds.usedRow + 1 > rowLimit || bounds.usedCol + 1 > colLimit;
  const activeSheetId = activeSheet.id ?? "";

  return (
    <div
      className={cn("ow-sheet-preview", className)}
      data-ow-sheet-preview="true"
      data-sheet-id={activeSheetId}
    >
      <div className="ow-sheet-preview-scroll">
        <SpreadsheetGrid
          workbook={workbook}
          sheet={activeSheet}
          evaluator={evaluator}
          rowLimit={rowLimit}
          colLimit={colLimit}
          ariaLabel={`Excel Lite sheet ${activeSheet.name ?? "Sheet"}`}
        />
      </div>
      {(orderedSheets.length > 1 || truncated) && (
        <div className="ow-sheet-preview-footer">
          {orderedSheets.length > 1 && (
            <div className="ow-sheet-preview-tabs" role="tablist" aria-label="Workbook sheets">
              {orderedSheets.map((sheet) => {
                const id = sheet.id ?? "";
                const active = id === activeSheetId;
                return (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className={cn("ow-sheet-preview-tab", active && "is-active")}
                    onClick={() => setPinnedSheetId(id)}
                  >
                    {sheet.name || "Sheet"}
                  </button>
                );
              })}
            </div>
          )}
          {truncated && (
            <span className="ow-sheet-preview-note">
              Preview limited to {rowLimit} rows × {colLimit} columns
            </span>
          )}
        </div>
      )}
    </div>
  );
}
