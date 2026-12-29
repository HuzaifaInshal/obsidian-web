/**
 * A compact, dependency-free spreadsheet formula evaluator tailored to the
 * formulas Excel Lite (Univer) stores in workbook JSON (`cell.f = "=SUM(A1:A5)"`).
 *
 * It implements a broad subset of Excel functions commonly used in vault
 * spreadsheets: arithmetic and comparisons, cell/range and cross-sheet
 * references (including `'Sheet name'!A1:B2`), aggregation, logical, text,
 * lookup and conditional functions. Unsupported functions fall back to the
 * cached value stored by Univer (or `#NAME?` if none exists).
 */
import { formatCellValue } from "@/lib/excellite-format";

export type FormulaScalar = number | string | boolean | null;

export interface FormulaContext {
  sheetId: string;
  currentRow: number;
  currentCol: number;
  getSheetByName: (name: string) => string | null;
  getCellScalar: (sheetId: string, row: number, col: number) => FormulaScalar;
  getSheetDimensions: (sheetId: string) => { rowCount: number; columnCount: number };
}

interface RangeValue {
  readonly kind: "range";
  readonly sheetId: string;
  readonly startRow: number;
  readonly startCol: number;
  readonly endRow: number;
  readonly endCol: number;
}

type FormulaValue = FormulaScalar | RangeValue;

type Token =
  | { type: "num"; value: number }
  | { type: "str"; value: string }
  | { type: "ident"; value: string }
  | { type: "ref"; sheet?: string; row: number; col: number }
  | { type: "op"; value: string }
  | { type: "lparen" }
  | { type: "rparen" }
  | { type: "comma" }
  | { type: "colon" }
  | { type: "error"; value: string }
  | { type: "eof" };

type Node =
  | { kind: "num"; value: number }
  | { kind: "str"; value: string }
  | { kind: "bool"; value: boolean }
  | { kind: "error"; value: string }
  | { kind: "ref"; sheet?: string; row: number; col: number }
  | {
      kind: "range";
      sheet?: string;
      startRow: number;
      startCol: number;
      endRow: number;
      endCol: number;
    }
  | { kind: "unary"; op: "+" | "-"; expr: Node }
  | { kind: "percent"; expr: Node }
  | { kind: "binary"; op: string; left: Node; right: Node }
  | { kind: "call"; name: string; args: Node[] };

type FormulaError =
  | "#NULL!"
  | "#DIV/0!"
  | "#VALUE!"
  | "#REF!"
  | "#NAME?"
  | "#NUM!"
  | "#N/A"
  | "#SPILL!"
  | "#CALC!";
const ERROR_LITERAL = /^#(?:NULL!|DIV\/0!|VALUE!|REF!|NAME\?|NUM!|N\/A|SPILL!|CALC!)$/;
const MAX_RANGE_CELLS = 50_000;

const CELL_REF = /^\$?([A-Za-z]{1,3})\$?([1-9]\d*)$/;

function isErrorValue(value: unknown): value is FormulaError {
  return typeof value === "string" && ERROR_LITERAL.test(value);
}

function colLettersToIndex(letters: string): number {
  let result = 0;
  const upper = letters.toUpperCase();
  for (const ch of upper) {
    result = result * 26 + (ch.charCodeAt(0) - 64);
  }
  return result - 1;
}

export function columnIndexToLetters(index: number): string {
  let n = Math.max(0, index) + 1;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function parseCellRefToken(token: string): { row: number; col: number } | null {
  const match = CELL_REF.exec(token);
  if (!match) return null;
  const col = colLettersToIndex(match[1] ?? "");
  const row = Number(match[2]) - 1;
  if (!Number.isFinite(row) || row < 0 || row > 1_048_575 || col < 0 || col > 16_383) {
    return null;
  }
  return { row, col };
}

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < source.length) {
    const ch = source[i] as string;
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (ch === '"') {
      i += 1;
      let value = "";
      while (i < source.length) {
        const c = source[i] as string;
        if (c === '"') {
          if (source[i + 1] === '"') {
            value += '"';
            i += 2;
            continue;
          }
          i += 1;
          break;
        }
        value += c;
        i += 1;
      }
      tokens.push({ type: "str", value });
      continue;
    }
    if (ch === "#") {
      const match = /^#(?:DIV\/0!|N\/A|NULL!|VALUE!|REF!|NAME\?|NUM!|SPILL!|CALC!)/i.exec(
        source.slice(i),
      );
      if (match) {
        tokens.push({ type: "error", value: match[0].toUpperCase() });
        i += match[0].length;
        continue;
      }
    }
    if (ch >= "0" && ch <= "9") {
      const match = /^\d+(?:\.\d*)?(?:[eE][+-]?\d+)?/.exec(source.slice(i));
      if (match) {
        tokens.push({ type: "num", value: Number(match[0]) });
        i += match[0].length;
        continue;
      }
    }
    if (ch === "." && source[i + 1] && /\d/.test(source[i + 1] as string)) {
      const match = /^\.\d+(?:[eE][+-]?\d+)?/.exec(source.slice(i));
      if (match) {
        tokens.push({ type: "num", value: Number(match[0]) });
        i += match[0].length;
        continue;
      }
    }
    if (ch === "'") {
      // Quoted sheet name followed by `!`.
      i += 1;
      let sheetName = "";
      while (i < source.length) {
        const c = source[i] as string;
        if (c === "'") {
          if (source[i + 1] === "'") {
            sheetName += "'";
            i += 2;
            continue;
          }
          i += 1;
          break;
        }
        sheetName += c;
        i += 1;
      }
      while (i < source.length && /\s/.test(source[i] as string)) i += 1;
      if (source[i] !== "!") {
        throw new Error("Invalid sheet reference");
      }
      i += 1;
      const refMatch = /^(\$?[A-Za-z]{1,3}\$?[1-9]\d*)/.exec(source.slice(i));
      if (!refMatch) throw new Error("Invalid cell reference");
      const parsed = parseCellRefToken(refMatch[0]);
      if (!parsed) throw new Error("Invalid cell reference");
      tokens.push({ type: "ref", sheet: sheetName, row: parsed.row, col: parsed.col });
      i += refMatch[0].length;
      continue;
    }
    if (/[A-Za-z_$]/.test(ch)) {
      let word = "";
      while (i < source.length && /[A-Za-z0-9_.$]/.test(source[i] as string)) {
        word += source[i];
        i += 1;
      }
      if (source[i] === "!") {
        i += 1;
        const refMatch = /^(\$?[A-Za-z]{1,3}\$?[1-9]\d*)/.exec(source.slice(i));
        if (!refMatch) throw new Error("Invalid cell reference");
        const parsed = parseCellRefToken(refMatch[0]);
        if (!parsed) throw new Error("Invalid cell reference");
        tokens.push({ type: "ref", sheet: word, row: parsed.row, col: parsed.col });
        i += refMatch[0].length;
        continue;
      }
      const ref = parseCellRefToken(word);
      if (ref) {
        // A cell reference is never immediately followed by `(`.
        if (source[i] === "(") {
          tokens.push({ type: "ident", value: word });
        } else {
          tokens.push({ type: "ref", row: ref.row, col: ref.col });
        }
      } else {
        tokens.push({ type: "ident", value: word });
      }
      continue;
    }
    if (ch === "(") {
      tokens.push({ type: "lparen" });
      i += 1;
      continue;
    }
    if (ch === ")") {
      tokens.push({ type: "rparen" });
      i += 1;
      continue;
    }
    if (ch === ",") {
      tokens.push({ type: "comma" });
      i += 1;
      continue;
    }
    if (ch === ":") {
      tokens.push({ type: "colon" });
      i += 1;
      continue;
    }
    const two = source.slice(i, i + 2);
    if (two === "<=" || two === ">=" || two === "<>") {
      tokens.push({ type: "op", value: two });
      i += 2;
      continue;
    }
    if ("+-*/^&=<>%".includes(ch)) {
      tokens.push({ type: "op", value: ch });
      i += 1;
      continue;
    }
    throw new Error(`Unexpected token ${ch}`);
  }
  tokens.push({ type: "eof" });
  return tokens;
}

class Parser {
  private readonly tokens: Token[];
  private index = 0;

  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }

  private peek(): Token {
    return this.tokens[this.index] ?? { type: "eof" };
  }

  private next(): Token {
    const token = this.peek();
    this.index += 1;
    return token;
  }

  private matchOp(...ops: string[]): string | null {
    const token = this.peek();
    if (token.type === "op" && ops.includes(token.value)) {
      this.index += 1;
      return token.value;
    }
    return null;
  }

  parse(): Node {
    const node = this.parseComparison();
    if (this.peek().type !== "eof") throw new Error("Unexpected trailing tokens");
    return node;
  }

  private parseComparison(): Node {
    let left = this.parseConcat();
    for (;;) {
      const op = this.matchOp("=", "<>", "<", ">", "<=", ">=");
      if (!op) return left;
      const right = this.parseConcat();
      left = { kind: "binary", op, left, right };
    }
  }

  private parseConcat(): Node {
    let left = this.parseAdd();
    while (this.matchOp("&")) {
      const right = this.parseAdd();
      left = { kind: "binary", op: "&", left, right };
    }
    return left;
  }

  private parseAdd(): Node {
    let left = this.parseMul();
    for (;;) {
      const op = this.matchOp("+", "-");
      if (!op) return left;
      const right = this.parseMul();
      left = { kind: "binary", op, left, right };
    }
  }

  private parseMul(): Node {
    let left = this.parsePower();
    for (;;) {
      const op = this.matchOp("*", "/");
      if (!op) return left;
      const right = this.parsePower();
      left = { kind: "binary", op, left, right };
    }
  }

  private parsePower(): Node {
    let base = this.parseUnary();
    if (this.matchOp("^")) {
      const exponent = this.parsePower();
      base = { kind: "binary", op: "^", left: base, right: exponent };
    }
    return base;
  }

  private parseUnary(): Node {
    const op = this.matchOp("+", "-");
    if (op) {
      return { kind: "unary", op: op as "+" | "-", expr: this.parseUnary() };
    }
    return this.parsePostfix();
  }

  private parsePostfix(): Node {
    let node = this.parsePrimary();
    while (this.matchOp("%")) {
      node = { kind: "percent", expr: node };
    }
    return node;
  }

  private parsePrimary(): Node {
    const token = this.next();
    switch (token.type) {
      case "num":
        return { kind: "num", value: token.value };
      case "str":
        return { kind: "str", value: token.value };
      case "error":
        return { kind: "error", value: token.value };
      case "ref": {
        if (this.peek().type === "colon") {
          this.next();
          const endToken = this.next();
          if (endToken.type !== "ref") throw new Error("Invalid range");
          return {
            kind: "range",
            sheet: token.sheet ?? endToken.sheet,
            startRow: Math.min(token.row, endToken.row),
            startCol: Math.min(token.col, endToken.col),
            endRow: Math.max(token.row, endToken.row),
            endCol: Math.max(token.col, endToken.col),
          };
        }
        return { kind: "ref", sheet: token.sheet, row: token.row, col: token.col };
      }
      case "ident": {
        const upper = token.value.toUpperCase();
        if (this.peek().type === "lparen") {
          this.next();
          const args: Node[] = [];
          if (this.peek().type !== "rparen") {
            for (;;) {
              args.push(this.parseComparison());
              if (this.peek().type === "comma") {
                this.next();
                continue;
              }
              break;
            }
          }
          const close = this.next();
          if (close.type !== "rparen") throw new Error("Missing closing parenthesis");
          return { kind: "call", name: upper, args };
        }
        if (upper === "TRUE") return { kind: "bool", value: true };
        if (upper === "FALSE") return { kind: "bool", value: false };
        // Unknown bare name (named range, table reference, etc.).
        return { kind: "error", value: "#NAME?" };
      }
      case "lparen": {
        const inner = this.parseComparison();
        const close = this.next();
        if (close.type !== "rparen") throw new Error("Missing closing parenthesis");
        return inner;
      }
      default:
        throw new Error("Unexpected token");
    }
  }
}

const astCache = new Map<string, Node | null>();

function parseFormula(formula: string): Node | null {
  const normalized = formula.trim();
  const cached = astCache.get(normalized);
  if (cached !== undefined) return cached;
  let ast: Node | null = null;
  try {
    const body = normalized.startsWith("=") ? normalized.slice(1) : normalized;
    ast = new Parser(tokenize(body)).parse();
  } catch {
    ast = null;
  }
  if (astCache.size > 1000) astCache.clear();
  astCache.set(normalized, ast);
  return ast;
}

/* -------------------------------------------------------------------------- */
/*                               Value coercion                               */
/* -------------------------------------------------------------------------- */

function scalarize(value: FormulaValue, ctx: FormulaContext): FormulaScalar {
  if (typeof value === "object" && value !== null) {
    if (value.startRow > value.endRow || value.startCol > value.endCol) return "#REF!";
    return ctx.getCellScalar(value.sheetId, value.startRow, value.startCol);
  }
  return value;
}

function toNumber(value: FormulaScalar): number | string {
  if (isErrorValue(value)) return value;
  if (value === null) return 0;
  if (typeof value === "number") return value;
  if (typeof value === "boolean") return value ? 1 : 0;
  const trimmed = value.trim();
  if (trimmed === "") return 0;
  const numeric = Number(trimmed.endsWith("%") ? trimmed.slice(0, -1) : trimmed);
  if (!Number.isFinite(numeric)) return "#VALUE!";
  return trimmed.endsWith("%") ? numeric / 100 : numeric;
}

function toText(value: FormulaScalar): string | string {
  if (isErrorValue(value)) return value;
  if (value === null) return "";
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  if (typeof value === "number") return formatCellValue(value);
  return value;
}

function toBoolean(value: FormulaScalar): boolean | string {
  if (isErrorValue(value)) return value;
  if (value === null) return false;
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0;
  const upper = value.trim().toUpperCase();
  if (upper === "TRUE") return true;
  if (upper === "FALSE") return false;
  const num = Number(upper);
  if (Number.isFinite(num) && upper !== "") return num !== 0;
  return "#VALUE!";
}

function compareScalars(left: FormulaScalar, right: FormulaScalar): number {
  if (left === null && right === null) return 0;
  if (left === null) {
    if (typeof right === "number") return compareScalars(0, right);
    if (typeof right === "string") return compareScalars("", right);
    if (typeof right === "boolean") return compareScalars(false, right);
    return -1;
  }
  if (right === null) return -compareScalars(right, left);
  if (typeof left === "number" && typeof right === "number") {
    return left === right ? 0 : left < right ? -1 : 1;
  }
  if (typeof left === "string" && typeof right === "string") {
    // Numeric strings compare numerically when both parse as numbers.
    if (left.trim() !== "" && right.trim() !== "" && !Number.isNaN(Number(left)) && !Number.isNaN(Number(right))) {
      const a = Number(left);
      const b = Number(right);
      return a === b ? 0 : a < b ? -1 : 1;
    }
    const a = left.toLowerCase();
    const b = right.toLowerCase();
    return a === b ? 0 : a < b ? -1 : 1;
  }
  if (typeof left === "boolean" && typeof right === "boolean") {
    return left === right ? 0 : left ? 1 : -1;
  }
  // Excel type ordering: number < text < boolean.
  const rank = (value: FormulaScalar): number =>
    typeof value === "number" ? 0 : typeof value === "string" ? 1 : 2;
  const rankDiff = rank(left) - rank(right);
  if (rankDiff !== 0) return rankDiff;
  // Try numeric conversion for mixed number/numeric-string comparisons.
  if (typeof left === "number" && typeof right === "string") {
    const num = Number(right);
    if (right.trim() !== "" && Number.isFinite(num)) {
      return left === num ? 0 : left < num ? -1 : 1;
    }
  }
  if (typeof right === "number" && typeof left === "string") {
    const num = Number(left);
    if (left.trim() !== "" && Number.isFinite(num)) {
      return num === right ? 0 : num < right ? -1 : 1;
    }
  }
  return 0;
}

function rangeDimensions(range: RangeValue): { rows: number; cols: number; cells: number } {
  const rows = range.endRow - range.startRow + 1;
  const cols = range.endCol - range.startCol + 1;
  return { rows, cols, cells: rows * cols };
}

function forEachValue(
  value: FormulaValue,
  ctx: FormulaContext,
  visitor: (scalar: FormulaScalar, row: number, col: number, fromRange: boolean) => void,
): void {
  if (typeof value === "object" && value !== null) {
    const { cells } = rangeDimensions(value);
    if (cells > MAX_RANGE_CELLS) return;
    for (let r = value.startRow; r <= value.endRow; r += 1) {
      for (let c = value.startCol; c <= value.endCol; c += 1) {
        visitor(ctx.getCellScalar(value.sheetId, r, c), r - value.startRow, c - value.startCol, true);
      }
    }
    return;
  }
  visitor(value, 0, 0, false);
}

function collectNumbers(args: FormulaValue[], ctx: FormulaContext): number[] | string {
  const numbers: number[] = [];
  let error: string | null = null;
  for (const arg of args) {
    forEachValue(arg, ctx, (scalar, _r, _c, fromRange) => {
      if (error) return;
      if (isErrorValue(scalar)) {
        error = scalar;
        return;
      }
      if (typeof scalar === "number") {
        numbers.push(scalar);
      } else if (typeof scalar === "boolean") {
        if (!fromRange) numbers.push(scalar ? 1 : 0);
      } else if (typeof scalar === "string" && !fromRange) {
        if (scalar.trim() !== "" && Number.isFinite(Number(scalar))) {
          numbers.push(Number(scalar));
        }
      }
    });
    if (error) return error;
  }
  return numbers;
}

function collectAll(args: FormulaValue[], ctx: FormulaContext): FormulaScalar[] {
  const values: FormulaScalar[] = [];
  for (const arg of args) {
    forEachValue(arg, ctx, (scalar) => {
      values.push(scalar);
    });
  }
  return values;
}

/* -------------------------------------------------------------------------- */
/*                                 Criteria                                   */
/* -------------------------------------------------------------------------- */

function wildcardToRegExp(pattern: string): RegExp {
  let out = "^";
  for (let i = 0; i < pattern.length; i += 1) {
    const ch = pattern[i] as string;
    if (ch === "~") {
      const next = pattern[i + 1];
      if (next !== undefined) {
        out += next.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        i += 1;
        continue;
      }
    }
    if (ch === "*") out += ".*";
    else if (ch === "?") out += ".";
    else out += ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`${out}$`, "i");
}

function buildCriteriaMatcher(criteria: FormulaScalar): (value: FormulaScalar) => boolean {
  if (isErrorValue(criteria)) return () => false;
  if (criteria === null) return (value) => value === null || value === "";
  if (typeof criteria === "number") {
    return (value) => {
      if (isErrorValue(value) || value === null) return false;
      const num = toNumber(value);
      return typeof num === "number" && num === criteria;
    };
  }
  if (typeof criteria === "boolean") {
    return (value) => {
      const bool = toBoolean(value);
      return typeof bool === "boolean" && bool === criteria;
    };
  }
  const text = criteria.trim();
  const operatorMatch = /^(<=|>=|<>|=|<|>)?(.*)$/.exec(text);
  const op = operatorMatch?.[1] ?? "=";
  const operandText = operatorMatch?.[2] ?? "";
  if (op === "=" || op === "<>") {
    const numeric = operandText.trim() !== "" && Number.isFinite(Number(operandText));
    if (numeric) {
      const target = Number(operandText);
      return (value) => {
        if (isErrorValue(value)) return false;
        const num = toNumber(value);
        const equal = typeof num === "number" && num === target;
        return op === "=" ? equal : !equal;
      };
    }
    if (operandText === "") {
      return (value) => {
        const empty = value === null || value === "";
        return op === "=" ? empty : !empty;
      };
    }
    if (/[*?]/.test(operandText)) {
      const regex = wildcardToRegExp(operandText);
      return (value) => {
        if (isErrorValue(value)) return false;
        const textValue = toText(value);
        const matched = typeof textValue === "string" && regex.test(textValue);
        return op === "=" ? matched : !matched;
      };
    }
    const lower = operandText.toLowerCase();
    return (value) => {
      if (isErrorValue(value)) return false;
      const textValue = toText(value);
      if (typeof textValue !== "string") return op === "<>";
      const equal = textValue.toLowerCase() === lower;
      return op === "=" ? equal : !equal;
    };
  }
  const numeric = operandText.trim() !== "" && Number.isFinite(Number(operandText));
  return (value) => {
    if (isErrorValue(value) || value === null) return false;
    if (numeric) {
      const num = toNumber(value);
      if (typeof num !== "number") return false;
      if (op === "<") return num < Number(operandText);
      if (op === "<=") return num <= Number(operandText);
      if (op === ">") return num > Number(operandText);
      if (op === ">=") return num >= Number(operandText);
      return false;
    }
    const textValue = toText(value);
    if (typeof textValue !== "string") return false;
    const cmp = compareScalars(textValue, operandText);
    if (op === "<") return cmp < 0;
    if (op === "<=") return cmp <= 0;
    if (op === ">") return cmp > 0;
    if (op === ">=") return cmp >= 0;
    return false;
  };
}

/* -------------------------------------------------------------------------- */
/*                                Evaluation                                  */
/* -------------------------------------------------------------------------- */

function resolveSheetId(sheetName: string | undefined, ctx: FormulaContext): string | null {
  if (sheetName === undefined) return ctx.sheetId;
  return ctx.getSheetByName(sheetName);
}

function normalizeFunctionName(name: string): string {
  return name
    .toUpperCase()
    .replace(/^_XLFN\./, "")
    .replace(/^_XLWS\./, "")
    .replace(/^_XLUD\./, "");
}

function evalNode(node: Node, ctx: FormulaContext): FormulaValue {
  switch (node.kind) {
    case "num":
      return node.value;
    case "str":
      return node.value;
    case "bool":
      return node.value;
    case "error":
      return node.value;
    case "ref": {
      const sheetId = resolveSheetId(node.sheet, ctx);
      if (sheetId === null) return "#REF!";
      const dims = ctx.getSheetDimensions(sheetId);
      if (node.row >= dims.rowCount || node.col >= dims.columnCount) return null;
      return ctx.getCellScalar(sheetId, node.row, node.col);
    }
    case "range": {
      const sheetId = resolveSheetId(node.sheet, ctx);
      if (sheetId === null) return "#REF!";
      return {
        kind: "range",
        sheetId,
        startRow: node.startRow,
        startCol: node.startCol,
        endRow: node.endRow,
        endCol: node.endCol,
      };
    }
    case "unary": {
      const value = toNumber(scalarize(evalNode(node.expr, ctx), ctx));
      if (typeof value === "string") return value;
      return node.op === "-" ? -value : value;
    }
    case "percent": {
      const value = toNumber(scalarize(evalNode(node.expr, ctx), ctx));
      if (typeof value === "string") return value;
      return value / 100;
    }
    case "binary": {
      if (["=", "<>", "<", ">", "<=", ">="].includes(node.op)) {
        const left = scalarize(evalNode(node.left, ctx), ctx);
        const right = scalarize(evalNode(node.right, ctx), ctx);
        if (isErrorValue(left)) return left;
        if (isErrorValue(right)) return right;
        const cmp = compareScalars(left, right);
        switch (node.op) {
          case "=":
            return cmp === 0;
          case "<>":
            return cmp !== 0;
          case "<":
            return cmp < 0;
          case "<=":
            return cmp <= 0;
          case ">":
            return cmp > 0;
          case ">=":
            return cmp >= 0;
        }
      }
      if (node.op === "&") {
        const left = toText(scalarize(evalNode(node.left, ctx), ctx));
        if (isErrorValue(left)) return left;
        const right = toText(scalarize(evalNode(node.right, ctx), ctx));
        if (isErrorValue(right)) return right;
        return left + right;
      }
      const left = toNumber(scalarize(evalNode(node.left, ctx), ctx));
      if (typeof left === "string") return left;
      const right = toNumber(scalarize(evalNode(node.right, ctx), ctx));
      if (typeof right === "string") return right;
      let result: number;
      switch (node.op) {
        case "+":
          result = left + right;
          break;
        case "-":
          result = left - right;
          break;
        case "*":
          result = left * right;
          break;
        case "/":
          if (right === 0) return "#DIV/0!";
          result = left / right;
          break;
        case "^":
          result = left ** right;
          break;
        default:
          return "#VALUE!";
      }
      if (!Number.isFinite(result)) return "#NUM!";
      return result;
    }
    case "call":
      return evalCall(node, ctx);
  }
}

function evalArgs(args: Node[], ctx: FormulaContext): FormulaValue[] {
  return args.map((arg) => evalNode(arg, ctx));
}

function scalarArg(args: FormulaValue[], index: number, ctx: FormulaContext): FormulaScalar {
  const value = args[index];
  return value === undefined ? null : scalarize(value, ctx);
}

function numericArg(args: FormulaValue[], index: number, ctx: FormulaContext, fallback?: number): number | string {
  const raw = scalarArg(args, index, ctx);
  if (raw === null && fallback !== undefined) return fallback;
  return toNumber(raw);
}

function evalCall(node: { name: string; args: Node[] }, ctx: FormulaContext): FormulaValue {
  const name = normalizeFunctionName(node.name);

  // Lazy / reference-sensitive functions first.
  switch (name) {
    case "IF": {
      if (node.args.length < 2) return "#VALUE!";
      const condition = toBoolean(scalarize(evalNode(node.args[0] as Node, ctx), ctx));
      if (typeof condition === "string") return condition;
      if (condition) {
        return evalNode(node.args[1] as Node, ctx);
      }
      const elseArg = node.args[2];
      return elseArg ? evalNode(elseArg, ctx) : false;
    }
    case "IFERROR": {
      if (node.args.length < 2) return "#VALUE!";
      try {
        const value = scalarize(evalNode(node.args[0] as Node, ctx), ctx);
        if (isErrorValue(value)) return evalNode(node.args[1] as Node, ctx);
        return value;
      } catch {
        return evalNode(node.args[1] as Node, ctx);
      }
    }
    case "IFNA": {
      if (node.args.length < 2) return "#VALUE!";
      const value = scalarize(evalNode(node.args[0] as Node, ctx), ctx);
      if (value === "#N/A") return evalNode(node.args[1] as Node, ctx);
      return value;
    }
    case "IFS": {
      for (let i = 0; i + 1 < node.args.length; i += 2) {
        const condition = toBoolean(scalarize(evalNode(node.args[i] as Node, ctx), ctx));
        if (typeof condition === "string") return condition;
        if (condition) return evalNode(node.args[i + 1] as Node, ctx);
      }
      return "#N/A";
    }
    case "AND":
    case "OR":
    case "XOR": {
      const values = evalArgs(node.args, ctx);
      const booleans: boolean[] = [];
      for (const value of values) {
        let error: string | null = null;
        forEachValue(value, ctx, (scalar) => {
          if (error) return;
          if (isErrorValue(scalar)) {
            error = scalar;
            return;
          }
          if (typeof scalar === "string" && scalar.trim() === "") return;
          const bool = toBoolean(scalar);
          if (typeof bool === "string") {
            error = bool;
            return;
          }
          booleans.push(bool);
        });
        if (error) return error;
      }
      if (name === "AND") return booleans.length > 0 && booleans.every(Boolean);
      if (name === "OR") return booleans.some(Boolean);
      return booleans.filter(Boolean).length % 2 === 1;
    }
    case "ROW":
      return ctx.currentRow + 1;
    case "COLUMN":
      return ctx.currentCol + 1;
    default:
      break;
  }

  const args = evalArgs(node.args, ctx);

  switch (name) {
    case "SUM":
    case "AVERAGE":
    case "MIN":
    case "MAX":
    case "PRODUCT": {
      const numbers = collectNumbers(args, ctx);
      if (typeof numbers === "string") return numbers;
      if (name === "SUM") return numbers.reduce((acc, n) => acc + n, 0);
      if (name === "PRODUCT") return numbers.reduce((acc, n) => acc * n, 1);
      if (numbers.length === 0) {
        if (name === "AVERAGE") return "#DIV/0!";
        return 0;
      }
      if (name === "AVERAGE") return numbers.reduce((acc, n) => acc + n, 0) / numbers.length;
      if (name === "MIN") return Math.min(...numbers);
      return Math.max(...numbers);
    }
    case "MEDIAN": {
      const numbers = collectNumbers(args, ctx);
      if (typeof numbers === "string") return numbers;
      if (numbers.length === 0) return "#NUM!";
      const sorted = [...numbers].sort((a, b) => a - b);
      const mid = Math.floor(sorted.length / 2);
      if (sorted.length % 2 === 1) return sorted[mid] ?? 0;
      return ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
    }
    case "STDEV":
    case "STDEV.S":
    case "STDEVP":
    case "STDEV.P":
    case "VAR":
    case "VAR.S":
    case "VARP":
    case "VAR.P": {
      const numbers = collectNumbers(args, ctx);
      if (typeof numbers === "string") return numbers;
      const population = name.endsWith(".P") || name === "STDEVP" || name === "VARP";
      if (numbers.length < (population ? 1 : 2)) return "#DIV/0!";
      const mean = numbers.reduce((acc, n) => acc + n, 0) / numbers.length;
      const variance =
        numbers.reduce((acc, n) => acc + (n - mean) ** 2, 0) /
        (population ? numbers.length : numbers.length - 1);
      if (name.startsWith("STDEV")) return Math.sqrt(variance);
      return variance;
    }
    case "COUNT":
    case "COUNTA":
    case "COUNTBLANK": {
      const values = collectAll(args, ctx);
      if (name === "COUNT") {
        return values.filter((value) => typeof value === "number").length;
      }
      if (name === "COUNTA") {
        return values.filter((value) => value !== null && value !== "").length;
      }
      return values.filter((value) => value === null || value === "").length;
    }
    case "SUMPRODUCT": {
      if (args.length === 0) return "#VALUE!";
      const matrices: number[][][] = [];
      let rows = 0;
      let cols = 0;
      for (const arg of args) {
        if (typeof arg !== "object" || arg === null) return "#VALUE!";
        const r = arg.endRow - arg.startRow + 1;
        const c = arg.endCol - arg.startCol + 1;
        if (rows === 0) {
          rows = r;
          cols = c;
        } else if (rows !== r || cols !== c) {
          return "#VALUE!";
        }
        const matrix: number[][] = [];
        for (let rr = 0; rr < r; rr += 1) {
          const rowValues: number[] = [];
          for (let cc = 0; cc < c; cc += 1) {
            const raw = ctx.getCellScalar(arg.sheetId, arg.startRow + rr, arg.startCol + cc);
            const num = toNumber(raw);
            rowValues.push(typeof num === "number" ? num : 0);
          }
          matrix.push(rowValues);
        }
        matrices.push(matrix);
      }
      let total = 0;
      for (let r = 0; r < rows; r += 1) {
        for (let c = 0; c < cols; c += 1) {
          let product = 1;
          for (const matrix of matrices) product *= matrix[r]?.[c] ?? 0;
          total += product;
        }
      }
      return total;
    }
    case "ABS": {
      const n = numericArg(args, 0, ctx);
      return typeof n === "string" ? n : Math.abs(n);
    }
    case "SIGN": {
      const n = numericArg(args, 0, ctx);
      return typeof n === "string" ? n : Math.sign(n);
    }
    case "INT": {
      const n = numericArg(args, 0, ctx);
      return typeof n === "string" ? n : Math.floor(n);
    }
    case "TRUNC": {
      const n = numericArg(args, 0, ctx);
      if (typeof n === "string") return n;
      const digits = numericArg(args, 1, ctx, 0);
      if (typeof digits === "string") return digits;
      const factor = 10 ** Math.trunc(digits);
      return Math.trunc(n * factor) / factor;
    }
    case "ROUND":
    case "ROUNDUP":
    case "ROUNDDOWN": {
      const n = numericArg(args, 0, ctx);
      if (typeof n === "string") return n;
      const digits = numericArg(args, 1, ctx, 0);
      if (typeof digits === "string") return digits;
      const factor = 10 ** Math.trunc(digits);
      const scaled = n * factor;
      if (name === "ROUND") {
        return (Math.sign(scaled) * Math.floor(Math.abs(scaled) + 0.5 + 1e-12)) / factor;
      }
      if (name === "ROUNDUP") {
        return (Math.sign(scaled) * Math.ceil(Math.abs(scaled) - 1e-12)) / factor;
      }
      return Math.trunc(scaled) / factor;
    }
    case "MOD": {
      const a = numericArg(args, 0, ctx);
      if (typeof a === "string") return a;
      const b = numericArg(args, 1, ctx);
      if (typeof b === "string") return b;
      if (b === 0) return "#DIV/0!";
      return a - b * Math.floor(a / b);
    }
    case "SQRT": {
      const n = numericArg(args, 0, ctx);
      if (typeof n === "string") return n;
      if (n < 0) return "#NUM!";
      return Math.sqrt(n);
    }
    case "POWER": {
      const a = numericArg(args, 0, ctx);
      if (typeof a === "string") return a;
      const b = numericArg(args, 1, ctx);
      if (typeof b === "string") return b;
      const result = a ** b;
      return Number.isFinite(result) ? result : "#NUM!";
    }
    case "EXP": {
      const n = numericArg(args, 0, ctx);
      return typeof n === "string" ? n : Math.exp(n);
    }
    case "LN": {
      const n = numericArg(args, 0, ctx);
      if (typeof n === "string") return n;
      return n > 0 ? Math.log(n) : "#NUM!";
    }
    case "LOG":
    case "LOG10": {
      const n = numericArg(args, 0, ctx);
      if (typeof n === "string") return n;
      if (n <= 0) return "#NUM!";
      if (name === "LOG10") return Math.log10(n);
      const base = numericArg(args, 1, ctx, 10);
      if (typeof base === "string") return base;
      if (base <= 0 || base === 1) return "#NUM!";
      return Math.log(n) / Math.log(base);
    }
    case "PI":
      return Math.PI;
    case "CEILING":
    case "CEILING.MATH": {
      const n = numericArg(args, 0, ctx);
      if (typeof n === "string") return n;
      const sig = numericArg(args, 1, ctx, 1);
      if (typeof sig === "string") return sig;
      if (sig === 0) return 0;
      return Math.ceil(n / sig) * sig;
    }
    case "FLOOR":
    case "FLOOR.MATH": {
      const n = numericArg(args, 0, ctx);
      if (typeof n === "string") return n;
      const sig = numericArg(args, 1, ctx, 1);
      if (typeof sig === "string") return sig;
      if (sig === 0) return "#DIV/0!";
      return Math.floor(n / sig) * sig;
    }
    case "NOT": {
      const bool = toBoolean(scalarArg(args, 0, ctx));
      return typeof bool === "string" ? bool : !bool;
    }
    case "TRUE":
      return true;
    case "FALSE":
      return false;
    case "NA":
      return "#N/A";
    case "ISBLANK":
      return scalarArg(args, 0, ctx) === null;
    case "ISNUMBER":
      return typeof scalarArg(args, 0, ctx) === "number";
    case "ISTEXT":
      return typeof scalarArg(args, 0, ctx) === "string" && !isErrorValue(scalarArg(args, 0, ctx));
    case "ISLOGICAL":
      return typeof scalarArg(args, 0, ctx) === "boolean";
    case "ISERROR":
      return isErrorValue(scalarArg(args, 0, ctx));
    case "ISNA":
      return scalarArg(args, 0, ctx) === "#N/A";
    case "ISEVEN":
    case "ISODD": {
      const n = numericArg(args, 0, ctx);
      if (typeof n === "string") return n;
      const even = Math.abs(Math.trunc(n)) % 2 === 0;
      return name === "ISEVEN" ? even : !even;
    }
    case "N": {
      const value = scalarArg(args, 0, ctx);
      if (isErrorValue(value)) return value;
      if (typeof value === "number") return value;
      if (typeof value === "boolean") return value ? 1 : 0;
      return 0;
    }
    case "LEN": {
      const text = toText(scalarArg(args, 0, ctx));
      return isErrorValue(text) ? text : text.length;
    }
    case "LEFT":
    case "RIGHT": {
      const text = toText(scalarArg(args, 0, ctx));
      if (isErrorValue(text)) return text;
      const count = numericArg(args, 1, ctx, 1);
      if (typeof count === "string") return count;
      const n = Math.max(0, Math.trunc(count));
      return name === "LEFT" ? text.slice(0, n) : n === 0 ? "" : text.slice(-n);
    }
    case "MID": {
      const text = toText(scalarArg(args, 0, ctx));
      if (isErrorValue(text)) return text;
      const start = numericArg(args, 1, ctx);
      if (typeof start === "string") return start;
      const count = numericArg(args, 2, ctx);
      if (typeof count === "string") return count;
      if (start < 1 || count < 0) return "#VALUE!";
      return text.slice(start - 1, start - 1 + Math.trunc(count));
    }
    case "TRIM": {
      const text = toText(scalarArg(args, 0, ctx));
      return isErrorValue(text) ? text : text.replace(/\s+/g, " ").trim();
    }
    case "UPPER":
    case "LOWER":
    case "PROPER": {
      const text = toText(scalarArg(args, 0, ctx));
      if (isErrorValue(text)) return text;
      if (name === "UPPER") return text.toUpperCase();
      if (name === "LOWER") return text.toLowerCase();
      return text.replace(/\b\w\S*/g, (word) => word[0]?.toUpperCase() + word.slice(1).toLowerCase());
    }
    case "CONCAT":
    case "CONCATENATE": {
      let out = "";
      for (const arg of args) {
        let error: string | null = null;
        forEachValue(arg, ctx, (scalar) => {
          if (error) return;
          const text = toText(scalar);
          if (isErrorValue(text)) {
            error = text;
            return;
          }
          out += text;
        });
        if (error) return error;
      }
      return out;
    }
    case "REPT": {
      const text = toText(scalarArg(args, 0, ctx));
      if (isErrorValue(text)) return text;
      const count = numericArg(args, 1, ctx);
      if (typeof count === "string") return count;
      const times = Math.trunc(count);
      if (times < 0 || times > 10000) return "#VALUE!";
      return text.repeat(times);
    }
    case "EXACT": {
      const a = toText(scalarArg(args, 0, ctx));
      if (isErrorValue(a)) return a;
      const b = toText(scalarArg(args, 1, ctx));
      if (isErrorValue(b)) return b;
      return a === b;
    }
    case "FIND":
    case "SEARCH": {
      const findText = toText(scalarArg(args, 0, ctx));
      if (isErrorValue(findText)) return findText;
      const within = toText(scalarArg(args, 1, ctx));
      if (isErrorValue(within)) return within;
      const start = numericArg(args, 2, ctx, 1);
      if (typeof start === "string") return start;
      const from = Math.max(0, Math.trunc(start) - 1);
      const haystack = name === "SEARCH" ? within.toLowerCase() : within;
      const needle = name === "SEARCH" ? findText.toLowerCase() : findText;
      const index = haystack.indexOf(needle, from);
      return index === -1 ? "#VALUE!" : index + 1;
    }
    case "SUBSTITUTE": {
      const text = toText(scalarArg(args, 0, ctx));
      if (isErrorValue(text)) return text;
      const oldText = toText(scalarArg(args, 1, ctx));
      if (isErrorValue(oldText)) return oldText;
      const newText = toText(scalarArg(args, 2, ctx));
      if (isErrorValue(newText)) return newText;
      if (oldText === "") return text;
      if (args.length >= 4) {
        const instance = numericArg(args, 3, ctx);
        if (typeof instance === "string") return instance;
        const target = Math.max(1, Math.trunc(instance));
        let index = 0;
        let count = 0;
        let out = "";
        while (index < text.length) {
          const found = text.indexOf(oldText, index);
          if (found === -1) break;
          count += 1;
          out += text.slice(index, found);
          out += count === target ? newText : oldText;
          index = found + oldText.length;
          if (count === target) break;
        }
        return out + text.slice(index);
      }
      return text.split(oldText).join(newText);
    }
    case "VALUE": {
      const raw = scalarArg(args, 0, ctx);
      const num = toNumber(raw);
      return typeof num === "string" ? num : num;
    }
    case "TEXT": {
      const raw = scalarArg(args, 0, ctx);
      if (isErrorValue(raw)) return raw;
      const pattern = toText(scalarArg(args, 1, ctx));
      if (isErrorValue(pattern)) return pattern;
      return formatCellValue(typeof raw === "number" ? raw : Number(toNumber(raw)), pattern);
    }
    case "DATE": {
      const year = numericArg(args, 0, ctx);
      if (typeof year === "string") return year;
      const month = numericArg(args, 1, ctx);
      if (typeof month === "string") return month;
      const day = numericArg(args, 2, ctx);
      if (typeof day === "string") return day;
      const date = new Date(Date.UTC(Math.trunc(year), Math.trunc(month) - 1, Math.trunc(day)));
      return (date.getTime() - Date.UTC(1899, 11, 30)) / 86_400_000;
    }
    case "TIME": {
      const hours = numericArg(args, 0, ctx);
      if (typeof hours === "string") return hours;
      const minutes = numericArg(args, 1, ctx);
      if (typeof minutes === "string") return minutes;
      const seconds = numericArg(args, 2, ctx);
      if (typeof seconds === "string") return seconds;
      return (hours * 3600 + minutes * 60 + seconds) / 86_400;
    }
    case "TODAY":
    case "NOW": {
      const now = new Date();
      const days = (Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - Date.UTC(1899, 11, 30)) / 86_400_000;
      if (name === "TODAY") return days;
      return days + (now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds()) / 86_400;
    }
    case "COUNTIF":
    case "SUMIF":
    case "AVERAGEIF": {
      if (node.args.length < 2) return "#VALUE!";
      const rangeArg = args[0];
      if (typeof rangeArg !== "object" || rangeArg === null) return "#VALUE!";
      const matcher = buildCriteriaMatcher(scalarArg(args, 1, ctx));
      const sumArg = args[2];
      const sumRange =
        typeof sumArg === "object" && sumArg !== null ? sumArg : rangeArg;
      let count = 0;
      let total = 0;
      const rows = rangeArg.endRow - rangeArg.startRow + 1;
      const cols = rangeArg.endCol - rangeArg.startCol + 1;
      for (let r = 0; r < rows; r += 1) {
        for (let c = 0; c < cols; c += 1) {
          const value = ctx.getCellScalar(rangeArg.sheetId, rangeArg.startRow + r, rangeArg.startCol + c);
          if (!matcher(value)) continue;
          count += 1;
          if (name === "COUNTIF") continue;
          const targetRow = sumRange.startRow + r;
          const targetCol = sumRange.startCol + c;
          if (targetRow > sumRange.endRow || targetCol > sumRange.endCol) continue;
          const raw = ctx.getCellScalar(sumRange.sheetId, targetRow, targetCol);
          const num = toNumber(raw);
          if (typeof num === "number") total += num;
        }
      }
      if (name === "COUNTIF") return count;
      if (name === "AVERAGEIF") return count === 0 ? "#DIV/0!" : total / count;
      return total;
    }
    case "COUNTIFS":
    case "SUMIFS":
    case "AVERAGEIFS": {
      if (args.length < 2) return "#VALUE!";
      let criteriaStart = 0;
      let sumRange: RangeValue | null = null;
      if (name !== "COUNTIFS") {
        const maybeRange = args[0];
        if (typeof maybeRange !== "object" || maybeRange === null) return "#VALUE!";
        sumRange = maybeRange;
        criteriaStart = 1;
      }
      const pairs: Array<{ range: RangeValue; matcher: (value: FormulaScalar) => boolean }> = [];
      for (let i = criteriaStart; i + 1 < args.length; i += 2) {
        const range = args[i];
        if (typeof range !== "object" || range === null) return "#VALUE!";
        pairs.push({ range, matcher: buildCriteriaMatcher(scalarArg(args, i + 1, ctx)) });
      }
      if (pairs.length === 0) return "#VALUE!";
      const base = pairs[0]?.range as RangeValue;
      const rows = base.endRow - base.startRow + 1;
      const cols = base.endCol - base.startCol + 1;
      let count = 0;
      let total = 0;
      for (let r = 0; r < rows; r += 1) {
        for (let c = 0; c < cols; c += 1) {
          let matched = true;
          for (const pair of pairs) {
            const value = ctx.getCellScalar(
              pair.range.sheetId,
              pair.range.startRow + r,
              pair.range.startCol + c,
            );
            if (!pair.matcher(value)) {
              matched = false;
              break;
            }
          }
          if (!matched) continue;
          count += 1;
          if (!sumRange) continue;
          const targetRow = sumRange.startRow + r;
          const targetCol = sumRange.startCol + c;
          if (targetRow > sumRange.endRow || targetCol > sumRange.endCol) continue;
          const num = toNumber(ctx.getCellScalar(sumRange.sheetId, targetRow, targetCol));
          if (typeof num === "number") total += num;
        }
      }
      if (name === "COUNTIFS") return count;
      if (name === "AVERAGEIFS") return count === 0 ? "#DIV/0!" : total / count;
      return total;
    }
    case "VLOOKUP":
    case "HLOOKUP": {
      if (args.length < 3) return "#VALUE!";
      const lookup = scalarArg(args, 0, ctx);
      if (isErrorValue(lookup)) return lookup;
      const table = args[1];
      if (typeof table !== "object" || table === null) return "#VALUE!";
      const index = numericArg(args, 2, ctx);
      if (typeof index === "string") return index;
      const colIndex = Math.trunc(index);
      if (colIndex < 1) return "#VALUE!";
      const approxRaw = scalarArg(args, 3, ctx);
      const approximate = args.length < 4 ? true : Boolean(toBoolean(approxRaw));

      const rows = table.endRow - table.startRow + 1;
      const cols = table.endCol - table.startCol + 1;
      if (name === "VLOOKUP") {
        if (colIndex > cols) return "#REF!";
        let matchRow = -1;
        for (let r = 0; r < rows; r += 1) {
          const candidate = ctx.getCellScalar(table.sheetId, table.startRow + r, table.startCol);
          if (isErrorValue(candidate)) continue;
          const cmp = compareScalars(candidate, lookup);
          if (!approximate) {
            if (cmp === 0) {
              matchRow = r;
              break;
            }
          } else if (cmp <= 0) {
            matchRow = r;
          } else {
            break;
          }
        }
        if (matchRow === -1) return "#N/A";
        return ctx.getCellScalar(
          table.sheetId,
          table.startRow + matchRow,
          table.startCol + colIndex - 1,
        );
      }
      if (colIndex > rows) return "#REF!";
      let matchCol = -1;
      for (let c = 0; c < cols; c += 1) {
        const candidate = ctx.getCellScalar(table.sheetId, table.startRow, table.startCol + c);
        if (isErrorValue(candidate)) continue;
        const cmp = compareScalars(candidate, lookup);
        if (!approximate) {
          if (cmp === 0) {
            matchCol = c;
            break;
          }
        } else if (cmp <= 0) {
          matchCol = c;
        } else {
          break;
        }
      }
      if (matchCol === -1) return "#N/A";
      return ctx.getCellScalar(
        table.sheetId,
        table.startRow + colIndex - 1,
        table.startCol + matchCol,
      );
    }
    case "MATCH": {
      if (args.length < 2) return "#VALUE!";
      const lookup = scalarArg(args, 0, ctx);
      if (isErrorValue(lookup)) return lookup;
      const lookupRange = args[1];
      if (typeof lookupRange !== "object" || lookupRange === null) return "#VALUE!";
      const matchTypeRaw = scalarArg(args, 2, ctx);
      const matchType = args.length < 3 ? 1 : typeof matchTypeRaw === "number" ? matchTypeRaw : 1;
      const isRow = lookupRange.startRow === lookupRange.endRow;
      const isCol = lookupRange.startCol === lookupRange.endCol;
      if (!isRow && !isCol) return "#N/A";
      const count = isRow
        ? lookupRange.endCol - lookupRange.startCol + 1
        : lookupRange.endRow - lookupRange.startRow + 1;
      let found = -1;
      for (let i = 0; i < count; i += 1) {
        const candidate = isRow
          ? ctx.getCellScalar(lookupRange.sheetId, lookupRange.startRow, lookupRange.startCol + i)
          : ctx.getCellScalar(lookupRange.sheetId, lookupRange.startRow + i, lookupRange.startCol);
        if (isErrorValue(candidate)) continue;
        const cmp = compareScalars(candidate, lookup);
        if (matchType === 0) {
          if (cmp === 0) {
            found = i + 1;
            break;
          }
        } else if (matchType > 0) {
          if (cmp <= 0) found = i + 1;
          else break;
        } else if (cmp >= 0) {
          found = i + 1;
        } else {
          break;
        }
      }
      return found === -1 ? "#N/A" : found;
    }
    case "INDEX": {
      if (args.length < 2) return "#VALUE!";
      const arrayArg = args[0];
      if (typeof arrayArg !== "object" || arrayArg === null) return "#VALUE!";
      const rowNum = numericArg(args, 1, ctx, 1);
      if (typeof rowNum === "string") return rowNum;
      const colNum = numericArg(args, 2, ctx, 1);
      if (typeof colNum === "string") return colNum;
      const rows = arrayArg.endRow - arrayArg.startRow + 1;
      const cols = arrayArg.endCol - arrayArg.startCol + 1;
      const r = Math.trunc(rowNum);
      const c = Math.trunc(colNum);
      if (r === 0 && c === 0) return "#VALUE!";
      if (r === 0) {
        if (c < 1 || c > cols) return "#REF!";
        return {
          kind: "range",
          sheetId: arrayArg.sheetId,
          startRow: arrayArg.startRow,
          endRow: arrayArg.endRow,
          startCol: arrayArg.startCol + c - 1,
          endCol: arrayArg.startCol + c - 1,
        };
      }
      if (c === 0) {
        if (r < 1 || r > rows) return "#REF!";
        return {
          kind: "range",
          sheetId: arrayArg.sheetId,
          startRow: arrayArg.startRow + r - 1,
          endRow: arrayArg.startRow + r - 1,
          startCol: arrayArg.startCol,
          endCol: arrayArg.endCol,
        };
      }
      if (r < 1 || r > rows || c < 1 || c > cols) return "#REF!";
      return ctx.getCellScalar(
        arrayArg.sheetId,
        arrayArg.startRow + r - 1,
        arrayArg.startCol + c - 1,
      );
    }
    case "CHOOSE": {
      const index = numericArg(args, 0, ctx);
      if (typeof index === "string") return index;
      const choice = args[Math.trunc(index)];
      return choice === undefined ? "#VALUE!" : scalarize(choice, ctx);
    }
    case "ROWS":
    case "COLUMNS": {
      const range = args[0];
      if (typeof range !== "object" || range === null) return 1;
      return name === "ROWS"
        ? range.endRow - range.startRow + 1
        : range.endCol - range.startCol + 1;
    }
    default:
      return "#NAME?";
  }
}

/** Evaluate an Excel formula string (`"=SUM(A1:A5)"`). Never throws. */
export function evaluateFormula(formula: string, ctx: FormulaContext): FormulaScalar {
  const ast = parseFormula(formula);
  if (!ast) return "#VALUE!";
  try {
    const value = evalNode(ast, ctx);
    const scalar = scalarize(value, ctx);
    return scalar;
  } catch {
    return "#VALUE!";
  }
}
