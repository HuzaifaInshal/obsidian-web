/**
 * Excel-style value formatting for Excel Lite (Univer) workbooks.
 *
 * Univer stores a number-format pattern on cell styles (`style.n.pattern`, or
 * `ls` in some versions). This module implements the commonly used subset of
 * Excel number/date formats so spreadsheets imported from `.xlsx` into Excel
 * Lite still display percentages, currency, thousands separators and dates
 * the way the desktop plugin shows them.
 */

const EXCEL_EPOCH_MS = Date.UTC(1899, 11, 30);
const MS_PER_DAY = 86_400_000;

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const MONTHS_SHORT = MONTHS.map((month) => month.slice(0, 3));
const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];
const WEEKDAYS_SHORT = WEEKDAYS.map((day) => day.slice(0, 3));

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

/** Convert an Excel serial date (1900 date system) to a UTC Date. */
export function excelSerialToDate(serial: number): Date {
  return new Date(EXCEL_EPOCH_MS + serial * MS_PER_DAY);
}

/** Convert a UTC date/time to an Excel serial date number. */
export function dateToExcelSerial(date: Date): number {
  return (date.getTime() - EXCEL_EPOCH_MS) / MS_PER_DAY;
}

export function formatGeneralNumber(value: number): string {
  if (!Number.isFinite(value)) {
    if (Number.isNaN(value)) return "#NUM!";
    return value > 0 ? "∞" : "-∞";
  }
  if (Object.is(value, -0)) return "0";
  if (Math.abs(value) >= 1e15 || (Math.abs(value) > 0 && Math.abs(value) < 1e-9)) {
    return value.toExponential(6).replace(/(\.\d*?)0+e/, "$1e").replace(/\.e/, "e");
  }
  // Trim binary floating-point noise (0.1 + 0.2 → 0.3) for display.
  const rounded = Number.parseFloat(value.toPrecision(15));
  return String(rounded);
}

interface ParsedSection {
  /** Section with quotes/brackets/escapes reduced to literal characters. */
  pieces: Array<{ char: string; literal: boolean }>;
  scalePercent: number;
}

function parseSection(section: string): ParsedSection {
  const pieces: Array<{ char: string; literal: boolean }> = [];
  let scalePercent = 1;
  let i = 0;
  while (i < section.length) {
    const ch = section[i] as string;
    if (ch === '"') {
      i += 1;
      while (i < section.length) {
        const c = section[i] as string;
        if (c === '"') {
          if (section[i + 1] === '"') {
            pieces.push({ char: '"', literal: true });
            i += 2;
            continue;
          }
          i += 1;
          break;
        }
        pieces.push({ char: c, literal: true });
        i += 1;
      }
      continue;
    }
    if (ch === "\\") {
      const next = section[i + 1];
      if (next !== undefined) pieces.push({ char: next, literal: true });
      i += 2;
      continue;
    }
    if (ch === "_") {
      // `_x` reserves the width of x; render a space to keep spacing close.
      pieces.push({ char: " ", literal: true });
      i += 2;
      continue;
    }
    if (ch === "*") {
      i += 2;
      continue;
    }
    if (ch === "[") {
      const close = section.indexOf("]", i + 1);
      const inner = close === -1 ? "" : section.slice(i + 1, close);
      i = close === -1 ? section.length : close + 1;
      // Currency/locale token such as `[$€-407]` or `[$$-409]`.
      if (inner.startsWith("$")) {
        const body = inner.slice(1);
        const dash = body.indexOf("-");
        const symbol = dash === -1 ? body : body.slice(0, dash);
        for (const c of symbol) pieces.push({ char: c, literal: true });
      }
      // Colors ([Red]) and conditions ([>100]) are ignored visually.
      continue;
    }
    if (ch === "%") {
      scalePercent *= 100;
      pieces.push({ char: "%", literal: true });
      i += 1;
      continue;
    }
    pieces.push({ char: ch, literal: false });
    i += 1;
  }
  return { pieces, scalePercent };
}

function isDatePattern(section: string): boolean {
  let inQuote = false;
  let hasDateToken = false;
  let hasNumberToken = false;
  for (let i = 0; i < section.length; i += 1) {
    const ch = section[i] as string;
    if (ch === '"') {
      inQuote = !inQuote;
      continue;
    }
    if (inQuote) continue;
    if (ch === "[" || ch === "\\") {
      // Skip bracketed blocks and escaped characters.
      if (ch === "[") {
        const close = section.indexOf("]", i + 1);
        i = close === -1 ? section.length : close;
      } else {
        i += 1;
      }
      continue;
    }
    if (/[ydhs]/i.test(ch)) hasDateToken = true;
    if (/[0#?]/.test(ch)) hasNumberToken = true;
  }
  if (!hasDateToken) return false;
  if (hasNumberToken && !/[ydhs]/i.test(section.replace(/"[^"]*"/g, "").replace(/\[[^\]]*\]/g, ""))) {
    return false;
  }
  // A pattern like `0.00 "days"` has date-like text only inside quotes; handled
  // above by skipping quoted content. Digits plus date letters usually means
  // something like `yyyy-mm-dd`.
  return !(hasNumberToken && /0\.0/.test(section));
}

export function formatExcelDate(serial: number, pattern: string): string {
  const date = excelSerialToDate(serial);
  if (Number.isNaN(date.getTime())) return "";
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  const day = date.getUTCDate();
  const weekday = date.getUTCDay();
  const hours = date.getUTCHours();
  const minutes = date.getUTCMinutes();
  const seconds = date.getUTCSeconds();

  const out: string[] = [];
  let i = 0;
  const lower = pattern.toLowerCase();
  while (i < pattern.length) {
    const ch = pattern[i] as string;
    if (ch === '"') {
      i += 1;
      while (i < pattern.length) {
        if (pattern[i] === '"') {
          i += 1;
          break;
        }
        out.push(pattern[i] as string);
        i += 1;
      }
      continue;
    }
    if (ch === "\\") {
      if (pattern[i + 1] !== undefined) out.push(pattern[i + 1] as string);
      i += 2;
      continue;
    }
    if (ch === "_") {
      out.push(" ");
      i += 2;
      continue;
    }
    if (ch === "[") {
      const close = pattern.indexOf("]", i + 1);
      i = close === -1 ? pattern.length : close + 1;
      continue;
    }
    const rest = lower.slice(i);
    if (rest.startsWith("am/pm") || rest.startsWith("a/p")) {
      const isAm = hours < 12;
      const token = rest.startsWith("am/pm")
        ? pattern.slice(i, i + 5)
        : pattern.slice(i, i + 3);
      out.push(
        token === token.toUpperCase()
          ? isAm
            ? token.startsWith("AM")
              ? "AM"
              : "A"
            : token.startsWith("AM")
              ? "PM"
              : "P"
          : isAm
            ? token.toLowerCase().startsWith("am")
              ? "am"
              : "a"
            : token.toLowerCase().startsWith("am")
              ? "pm"
              : "p",
      );
      i += token.length;
      continue;
    }
    if (rest.startsWith("yyyy")) {
      out.push(String(year).padStart(4, "0"));
      i += 4;
      continue;
    }
    if (rest.startsWith("yy")) {
      out.push(String(year).slice(-2).padStart(2, "0"));
      i += 2;
      continue;
    }
    if (rest.startsWith("mmmm")) {
      out.push(MONTHS[month] ?? "");
      i += 4;
      continue;
    }
    if (rest.startsWith("mmm")) {
      out.push(MONTHS_SHORT[month] ?? "");
      i += 3;
      continue;
    }
    if (rest.startsWith("dddd")) {
      out.push(WEEKDAYS[weekday] ?? "");
      i += 4;
      continue;
    }
    if (rest.startsWith("ddd")) {
      out.push(WEEKDAYS_SHORT[weekday] ?? "");
      i += 3;
      continue;
    }
    if (rest.startsWith("dd")) {
      out.push(pad2(day));
      i += 2;
      continue;
    }
    if (rest.startsWith("hh")) {
      const displayHour = hours % 12 === 0 ? 12 : hours % 12;
      const uses24 = pattern.includes("h") && !/am\/pm|a\/p/i.test(pattern);
      out.push(pad2(uses24 ? hours : displayHour));
      i += 2;
      continue;
    }
    if (rest.startsWith("ss")) {
      out.push(pad2(seconds));
      i += 2;
      continue;
    }
    if (rest.startsWith("mm")) {
      // `mm` directly after h or before s is minutes, otherwise months.
      const prev = lower[i - 1];
      const next = lower[i + 2];
      const isMinute = prev === "h" || prev === ":" || next === ":" || next === "s";
      out.push(pad2(isMinute ? minutes : month + 1));
      i += 2;
      continue;
    }
    if (rest.startsWith("m")) {
      const prev = lower[i - 1];
      const next = lower[i + 1];
      const isMinute = prev === "h" || prev === ":" || next === ":" || next === "s";
      out.push(String(isMinute ? minutes : month + 1));
      i += 1;
      continue;
    }
    if (rest.startsWith("d")) {
      out.push(String(day));
      i += 1;
      continue;
    }
    if (rest.startsWith("h")) {
      const displayHour = hours % 12 === 0 ? 12 : hours % 12;
      const uses24 = !/am\/pm|a\/p/i.test(pattern);
      out.push(String(uses24 ? hours : displayHour));
      i += 1;
      continue;
    }
    if (rest.startsWith("s")) {
      out.push(String(seconds));
      i += 1;
      continue;
    }
    if (rest.startsWith("y")) {
      out.push(String(year));
      i += 1;
      continue;
    }
    out.push(ch);
    i += 1;
  }
  return out.join("");
}

function formatNumberSection(value: number, section: string): string | null {
  const { pieces, scalePercent } = parseSection(section);
  const chars = pieces.map((piece) => (piece.literal ? "\u0000" : piece.char));

  // Locate the numeric placeholder run (digits/./,/E tokens).
  const isNumericChar = (ch: string): boolean => /[0#?.,Ee]/.test(ch);
  let start = -1;
  let end = -1;
  for (let i = 0; i < chars.length; i += 1) {
    const ch = chars[i] as string;
    if (ch !== "\u0000" && isNumericChar(ch)) {
      if (start === -1) start = i;
      end = i;
    }
  }
  if (start === -1) return null;

  const prefix = pieces
    .slice(0, start)
    .map((piece) => piece.char)
    .join("");
  const suffix = pieces
    .slice(end + 1)
    .map((piece) => piece.char)
    .join("");
  const core = chars.slice(start, end + 1).join("");
  const scaled = value * scalePercent;

  // Scientific notation (`0.00E+00`).
  const sciMatch = /^([0#?.,]+)[Ee]([+-])([0#]+)$/.exec(core);
  if (sciMatch) {
    const mantissaPattern = sciMatch[1] ?? "0";
    const sign = sciMatch[2] ?? "+";
    const expPattern = sciMatch[3] ?? "00";
    const decimals = mantissaPattern.includes(".")
      ? mantissaPattern.split(".")[1]?.replace(/[^0#?]/g, "").length ?? 0
      : 0;
    const expDigits = Math.max(1, expPattern.length);
    const [mantissa, exponentRaw] = scaled.toExponential(decimals).split("e");
    const exponent = Number(exponentRaw ?? 0);
    const expSign = exponent < 0 ? "-" : sign === "+" ? "+" : "";
    return `${prefix}${mantissa}E${expSign}${String(Math.abs(exponent)).padStart(expDigits, "0")}${suffix}`;
  }

  const dot = core.indexOf(".");
  const intPattern = dot === -1 ? core : core.slice(0, dot);
  const fracPattern = dot === -1 ? "" : core.slice(dot + 1);
  const useGrouping = intPattern.includes(",");
  const minIntDigits = (intPattern.match(/0/g) ?? []).length;
  const minDecimals = (fracPattern.match(/0/g) ?? []).length;
  const maxDecimals = (fracPattern.match(/[0#?]/g) ?? []).length;
  const onlyOptional = !intPattern.includes("0") && !fracPattern.includes("0");

  if (onlyOptional && Math.abs(scaled) < 1e-12) {
    return `${prefix}${suffix}`.replace(/\u0000/g, "");
  }

  let absolute = Math.abs(scaled);
  // Scaling commas (a comma immediately after the last placeholder divides by 1000).
  const trailingCommas = /,+$/.exec(intPattern)?.[0]?.length ?? 0;
  for (let i = 0; i < trailingCommas; i += 1) absolute /= 1000;

  let fixed = absolute.toFixed(Math.min(maxDecimals, 15));
  let [intPart = "0", fracPart = ""] = fixed.split(".");
  if (minIntDigits > intPart.length) intPart = intPart.padStart(minIntDigits, "0");
  if (maxDecimals > minDecimals && fracPart.length > minDecimals) {
    // Trim optional trailing zeros beyond the required minimum.
    let trimmed = fracPart.replace(/0+$/, "");
    if (trimmed.length < minDecimals) trimmed = fracPart.slice(0, minDecimals);
    fracPart = trimmed;
  }
  if (maxDecimals === 0) fracPart = "";
  if (useGrouping) {
    intPart = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }
  fixed = fracPart.length > 0 ? `${intPart}.${fracPart}` : intPart;
  return `${prefix}${fixed}${suffix}`.replace(/\u0000/g, "");
}

/**
 * Format a numeric cell value using an Excel number-format pattern.
 * Falls back to the general format if the pattern cannot be interpreted.
 */
export function formatNumberWithPattern(value: number, pattern: string): string {
  const trimmed = pattern.trim();
  if (!trimmed || trimmed.toLowerCase() === "general") {
    return formatGeneralNumber(value);
  }
  if (isDatePattern(trimmed)) {
    return formatExcelDate(value, trimmed);
  }
  const sections = splitFormatSections(trimmed);
  if (sections.length === 0) return formatGeneralNumber(value);

  let section: string;
  let useAbsolute = false;
  let autoNegative = false;
  if (sections.length === 1) {
    section = sections[0] as string;
    autoNegative = value < 0;
    useAbsolute = true;
  } else if (value > 0) {
    section = sections[0] as string;
  } else if (value < 0) {
    section = sections[1] as string;
    useAbsolute = true;
  } else {
    section = sections[2] ?? sections[0] ?? trimmed;
  }

  const displayValue = useAbsolute ? Math.abs(value) : value;
  const formatted = formatNumberSection(displayValue, section);
  if (formatted === null) return formatGeneralNumber(value);
  if (autoNegative && displayValue !== 0 && !formatted.startsWith("-")) return `-${formatted}`;
  return formatted;
}

function splitFormatSections(pattern: string): string[] {
  const sections: string[] = [];
  let current = "";
  let inQuote = false;
  let bracketDepth = 0;
  for (let i = 0; i < pattern.length; i += 1) {
    const ch = pattern[i] as string;
    if (ch === '"') {
      inQuote = !inQuote;
      current += ch;
      continue;
    }
    if (!inQuote && ch === "[") bracketDepth += 1;
    if (!inQuote && ch === "]" && bracketDepth > 0) bracketDepth -= 1;
    if (!inQuote && bracketDepth === 0 && ch === "\\") {
      current += ch + (pattern[i + 1] ?? "");
      i += 1;
      continue;
    }
    if (!inQuote && bracketDepth === 0 && ch === ";") {
      sections.push(current);
      current = "";
      continue;
    }
    current += ch;
  }
  sections.push(current);
  return sections;
}

/**
 * Format any cell value for display. `pattern` is the cell's Excel number
 * format (from `style.n.pattern` / `n.pattern`), if any.
 */
export function formatCellValue(value: unknown, pattern?: string | null): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  if (typeof value === "number") {
    if (pattern) return formatNumberWithPattern(value, pattern);
    return formatGeneralNumber(value);
  }
  return String(value);
}
