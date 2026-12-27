export interface FuzzyMatch {
  score: number;
  indices: number[];
}

/**
 * Lightweight case-insensitive subsequence fuzzy matcher (similar to editor
 * command palettes). Rewards consecutive characters and word-start hits.
 * Returns null when the query is not a subsequence of the text.
 */
export function fuzzyMatch(query: string, text: string): FuzzyMatch | null {
  const q = query.trim().toLowerCase();
  if (!q) return { score: 0, indices: [] };
  const lower = text.toLowerCase();
  const indices: number[] = [];
  let searchFrom = 0;
  let score = 0;
  let previousIndex = -2;
  const queryChars = Array.from(q);
  const lowerChars = Array.from(lower);
  const lengthDelta = lowerChars.length - queryChars.length;

  for (let qi = 0; qi < queryChars.length; qi += 1) {
    const qChar = queryChars[qi] as string;
    let found = -1;
    for (let ti = searchFrom; ti < lowerChars.length; ti += 1) {
      if (lowerChars[ti] === qChar) {
        found = ti;
        break;
      }
    }
    if (found === -1) return null;
    indices.push(found);
    score += 10;
    if (found === previousIndex + 1) score += 14; // consecutive bonus
    if (found === 0) {
      score += 12;
    } else {
      const prev = lowerChars[found - 1] ?? "";
      if (/[\s/_.-]/.test(prev)) score += 9; // word-start bonus
      else if (/[a-z]/.test(prev) && /[A-Z]/.test(text[found] ?? "")) score += 6; // camelCase
    }
    if (text[found] === qChar) score += 1; // exact-case nudge
    previousIndex = found;
    searchFrom = found + 1;
  }

  // Slightly prefer shorter targets when match quality is otherwise equal.
  score -= Math.min(lengthDelta, 80) * 0.12;
  return { score, indices };
}

/** Sort matches descending by score then shorter text. */
export function compareFuzzy<T extends { score: number; text: string }>(a: T, b: T): number {
  return b.score - a.score || a.text.length - b.text.length || a.text.localeCompare(b.text);
}
