"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
} from "react";
import {
  defaultUrlTransform,
  type Components,
  type UrlTransform,
} from "react-markdown";
import ReactMarkdown from "react-markdown";
import type { PluggableList } from "unified";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import { ChevronRight } from "lucide-react";
import {
  dreamTableMergeAt,
  parseDreamTable,
  resolveDreamTableBorder,
  resolveDreamTableStyle,
  type DreamTableModel,
  type DreamTableRange,
} from "@/lib/dreamtable";
import { parseWikilinkInner } from "@/lib/paths";
import { cn } from "@/lib/utils";
import remarkWikilinks from "./plugins/remark-wikilinks";

interface DreamTableProps {
  source: string;
  currentPath: string;
  onOpenWikilink?: (inner: string, fromPath: string) => Promise<void> | void;
}

const CELL_REMARK_PLUGINS: PluggableList = [remarkGfm, remarkMath, remarkWikilinks];
const CELL_REHYPE_PLUGINS: PluggableList = [rehypeKatex];

const cellUrlTransform: UrlTransform = (url) => {
  if (typeof url === "string" && url.startsWith("wikilink:")) return url;
  return defaultUrlTransform(url);
};

/**
 * Read-only renderer for Obsidian's `dreamtable` fenced code blocks.
 *
 * The block stays untouched in the editor/GitHub file; Reading view parses the
 * YAML into a table with merged cells, colors, styling, widths, sticky frozen
 * rows/columns, collapsible headers and inline Markdown/Wikilink cells. Invalid
 * blocks show the same kind of error list as the Obsidian plugin instead of
 * breaking the note.
 */
export function DreamTable({ source, currentPath, onOpenWikilink }: DreamTableProps) {
  const parsed = useMemo(() => parseDreamTable(source), [source]);

  if (!parsed.ok) {
    return (
      <div className="ow-dreamtable-error" role="note" data-ow-dreamtable-error="true">
        <strong>Dream Table: cannot render this table</strong>
        <ul>
          {parsed.errors.map((error, index) => (
            <li key={`${index}-${error}`}>{error}</li>
          ))}
        </ul>
      </div>
    );
  }

  return (
    <DreamTableView
      table={parsed.table}
      currentPath={currentPath}
      onOpenWikilink={onOpenWikilink}
    />
  );
}

function DreamTableView({
  table,
  currentPath,
  onOpenWikilink,
}: {
  table: DreamTableModel;
  currentPath: string;
  onOpenWikilink?: (inner: string, fromPath: string) => Promise<void> | void;
}) {
  const [collapsed, setCollapsed] = useState(table.collapsed);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const tableRef = useRef<HTMLTableElement | null>(null);

  const hasFrozen = table.freezeRows > 0 || table.freezeCols > 0;

  /* Frozen cells use position:sticky; measure their natural offsets after
   * layout (and whenever the table changes size) so multiple frozen rows and
   * columns stack correctly. */
  useEffect(() => {
    if (!hasFrozen) return;
    const wrapper = wrapperRef.current;
    const tableEl = tableRef.current;
    if (!wrapper || !tableEl) return;

    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const cells = Array.from(
          tableEl.querySelectorAll<HTMLTableCellElement>(
            "td.ow-dt-frozen-row, td.ow-dt-frozen-col",
          ),
        );
        if (cells.length === 0) return;
        for (const cell of cells) {
          cell.style.top = "";
          cell.style.left = "";
        }
        tableEl.classList.add("is-measuring");
        // Sticky offsets are measured relative to the table itself. Both the
        // table and its cells move together while scrolling, so the difference
        // is each cell's natural (unscrolled) position in the table.
        const origin = tableEl.getBoundingClientRect();
        const offsets = cells.map((cell) => {
          const rect = cell.getBoundingClientRect();
          return {
            cell,
            top: rect.top - origin.top,
            left: rect.left - origin.left,
          };
        });
        tableEl.classList.remove("is-measuring");
        for (const { cell, top, left } of offsets) {
          if (cell.classList.contains("ow-dt-frozen-row")) {
            cell.style.top = `${Math.max(0, Math.round(top * 100) / 100)}px`;
          }
          if (cell.classList.contains("ow-dt-frozen-col")) {
            cell.style.left = `${Math.max(0, Math.round(left * 100) / 100)}px`;
          }
        }
      });
    };

    measure();
    const observer =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    observer?.observe(tableEl);
    window.addEventListener("resize", measure);
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [hasFrozen, table, collapsed]);

  const fixedWidths = table.widths.some((width) => width !== null);
  let totalFixedWidth = 0;
  for (let col = 0; col < table.colCount; col += 1) {
    const width = table.widths[col] ?? 120;
    totalFixedWidth += width;
  }

  const wrapperStyle: CSSProperties = {};
  if (table.maxHeight !== null) wrapperStyle.maxHeight = `${table.maxHeight}px`;
  if (table.maxWidth !== null) wrapperStyle.maxWidth = `${table.maxWidth}px`;

  const tableStyle: CSSProperties = {};
  if (fixedWidths) {
    tableStyle.tableLayout = "fixed";
    tableStyle.width = `${totalFixedWidth}px`;
  }

  const visibleRowCount =
    collapsed && table.header > 0 ? table.header : table.rowCount;

  const headerRows: ReactNode[] = [];
  const bodyRows: ReactNode[] = [];

  for (let row = 0; row < visibleRowCount; row += 1) {
    const inHeader = row < table.header;
    const cells: ReactNode[] = [];

    for (let col = 0; col < table.colCount; col += 1) {
      const merge = dreamTableMergeAt(table, row, col);
      if (merge && (merge.top !== row || merge.left !== col)) continue;
      cells.push(
        <DreamTableCell
          key={`${row}-${col}`}
          table={table}
          row={row}
          col={col}
          merge={merge}
          currentPath={currentPath}
          onOpenWikilink={onOpenWikilink}
          collapsed={collapsed}
          onToggleCollapsed={() => setCollapsed((value) => !value)}
        />,
      );
    }

    const tr = <tr key={`row-${row}`}>{cells}</tr>;
    if (inHeader) headerRows.push(tr);
    else bodyRows.push(tr);
  }

  return (
    <div
      ref={wrapperRef}
      className={cn(
        "ow-dreamtable-wrap",
        table.freezeRows > 0 && "has-frozen-rows",
        table.maxHeight !== null && "has-max-height",
        table.maxWidth !== null && "has-max-width",
      )}
      style={wrapperStyle}
      data-ow-dreamtable="true"
    >
      <table
        ref={tableRef}
        className={cn(
          "ow-dreamtable",
          collapsed && "is-collapsed",
          hasFrozen && "has-frozen",
        )}
        style={tableStyle}
      >
        <colgroup>
          {Array.from({ length: table.colCount }, (_, col) => {
            const width = fixedWidths ? (table.widths[col] ?? 120) : table.widths[col];
            return (
              <col
                key={`col-${col}`}
                data-col={col}
                style={width !== null && width !== undefined ? { width: `${width}px` } : undefined}
              />
            );
          })}
        </colgroup>
        {table.header > 0 && <thead>{headerRows}</thead>}
        {bodyRows.length > 0 && <tbody>{bodyRows}</tbody>}
      </table>
    </div>
  );
}

function DreamTableCell({
  table,
  row,
  col,
  merge,
  currentPath,
  onOpenWikilink,
  collapsed,
  onToggleCollapsed,
}: {
  table: DreamTableModel;
  row: number;
  col: number;
  merge: DreamTableRange | undefined;
  currentPath: string;
  onOpenWikilink?: (inner: string, fromPath: string) => Promise<void> | void;
  collapsed: boolean;
  onToggleCollapsed: () => void;
}) {
  const style = resolveDreamTableStyle(table, row, col);
  const border = resolveDreamTableBorder(table, style);

  const frozenRow = (merge?.bottom ?? row) < table.freezeRows;
  const frozenCol = (merge?.right ?? col) < table.freezeCols;
  const isFrozen = frozenRow || frozenCol;

  const css: CSSProperties = {};
  if (style.fg) css.color = style.fg;
  if (style.align) css.textAlign = style.align;
  if (style.valign) css.verticalAlign = style.valign;

  const padding = style.padding ?? table.padding;
  if (padding !== null && padding !== undefined) css.padding = `${padding}px`;

  const lineHeight = style.lineHeight ?? table.lineHeight;
  if (lineHeight !== null && lineHeight !== undefined) css.lineHeight = String(lineHeight);

  const fontSize = style.fontSize ?? table.fontSize;
  if (fontSize !== null && fontSize !== undefined) css.fontSize = `${fontSize}px`;

  const fontFamily = style.fontFamily ?? table.fontFamily;
  if (fontFamily) css.fontFamily = fontFamily;

  if (border.width !== undefined) css.borderWidth = `${border.width}px`;
  if (border.style !== undefined) {
    css.borderStyle = border.style === "none" ? "hidden" : border.style;
  }
  if (border.color !== undefined) css.borderColor = border.color;

  let appliedStyle: CSSProperties = css;
  if (isFrozen && style.bg) {
    // Frozen cells are laid over an opaque base so scrolled cells cannot show
    // through translucent backgrounds; the color is layered in CSS instead.
    appliedStyle = {
      ...css,
      ["--ow-dt-cell-bg" as string]: style.bg,
    } as CSSProperties;
  } else if (!isFrozen && style.bg) {
    css.backgroundColor = style.bg;
  }

  const content = table.rows[row]?.[col] ?? "";
  const isCollapseCell = table.header > 0 && row === 0 && col === 0;

  return (
    <td
      data-row={row}
      data-col={col}
      rowSpan={merge ? merge.bottom - merge.top + 1 : undefined}
      colSpan={merge ? merge.right - merge.left + 1 : undefined}
      className={cn(
        "ow-dt-cell",
        frozenRow && "ow-dt-frozen-row",
        frozenCol && "ow-dt-frozen-col",
        style.bold === true && "ow-dt-bold",
        style.italic === true && "ow-dt-italic",
        style.script === "sub" && "ow-dt-sub",
        style.script === "sup" && "ow-dt-sup",
      )}
      style={appliedStyle}
    >
      <div className="ow-dt-cell-content">
        {isCollapseCell && (
          <button
            type="button"
            className="ow-dt-collapse"
            aria-expanded={!collapsed}
            aria-label={collapsed ? "Expand table" : "Collapse table"}
            onClick={onToggleCollapsed}
          >
            <ChevronRight
              className={cn("h-3.5 w-3.5 transition-transform", !collapsed && "rotate-90")}
              aria-hidden="true"
            />
          </button>
        )}
        {content ? (
          <DreamTableCellMarkdown
            content={content}
            currentPath={currentPath}
            onOpenWikilink={onOpenWikilink}
          />
        ) : null}
      </div>
    </td>
  );
}

function DreamTableCellMarkdown({
  content,
  currentPath,
  onOpenWikilink,
}: {
  content: string;
  currentPath: string;
  onOpenWikilink?: (inner: string, fromPath: string) => Promise<void> | void;
}) {
  const components = useMemo<Components>(() => {
    return {
      a: ({ href, children, node: _node, ...props }) => {
        if (typeof href === "string" && href.startsWith("wikilink:")) {
          let inner = href.slice("wikilink:".length);
          try {
            inner = decodeURIComponent(inner);
          } catch {
            // Keep the encoded text if it was malformed.
          }
          const display = parseWikilinkInner(inner).display;
          return (
            <a
              href="#"
              className="wikilink"
              title={`Open [[${inner}]]`}
              onClick={(event: MouseEvent<HTMLAnchorElement>) => {
                event.preventDefault();
                if (onOpenWikilink) void onOpenWikilink(inner, currentPath);
              }}
            >
              {children ?? display}
            </a>
          );
        }
        const isExternal = typeof href === "string" && /^https?:\/\//i.test(href);
        return (
          <a
            href={href}
            {...props}
            {...(isExternal ? { target: "_blank", rel: "noopener noreferrer" } : {})}
          >
            {children}
          </a>
        );
      },
    };
  }, [currentPath, onOpenWikilink]);

  return (
    <div className="ow-dt-md">
      <ReactMarkdown
        remarkPlugins={CELL_REMARK_PLUGINS}
        rehypePlugins={CELL_REHYPE_PLUGINS}
        urlTransform={cellUrlTransform}
        components={components}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
