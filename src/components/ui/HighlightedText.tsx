import { clamp, cn } from "@/lib/utils";

interface HighlightedTextProps {
  text: string;
  /** Start offset (UTF-16 code units) of the match inside `text`, if known. */
  start?: number;
  /** Match length in UTF-16 code units. */
  length?: number;
  className?: string;
}

/** Renders a search snippet with the matched substring highlighted. */
export function HighlightedText({
  text,
  start,
  length,
  className,
}: HighlightedTextProps) {
  const safeText = text ?? "";
  const hasMatch =
    typeof start === "number" &&
    typeof length === "number" &&
    length > 0 &&
    Number.isFinite(start) &&
    Number.isFinite(length);

  if (!hasMatch) {
    return <span className={className}>{safeText}</span>;
  }

  const from = clamp(Math.floor(start), 0, safeText.length);
  const to = clamp(from + Math.floor(length), from, safeText.length);
  if (from === to) {
    return <span className={className}>{safeText}</span>;
  }

  return (
    <span className={className}>
      {safeText.slice(0, from)}
      <mark className="rounded-[2px] bg-[#7c3aed]/40 px-0.5 text-[#f3edff]">
        {safeText.slice(from, to)}
      </mark>
      {safeText.slice(to)}
    </span>
  );
}

/** Highlight a plain-text preview by case-insensitive query (fallback when offsets are absent). */
export function HighlightedQuery({
  text,
  query,
  className,
}: {
  text: string;
  query: string;
  className?: string;
}) {
  const needle = query.trim();
  if (!needle) return <span className={className}>{text}</span>;
  const index = text.toLowerCase().indexOf(needle.toLowerCase());
  if (index === -1) return <span className={cn(className)}>{text}</span>;
  return (
    <HighlightedText
      text={text}
      start={index}
      length={needle.length}
      className={className}
    />
  );
}
