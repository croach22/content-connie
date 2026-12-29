import type { EmphasisToken } from "../shared/caption-types";
import { SYMBOLS } from "./classify-tokens";

type PendingLine = EmphasisToken[];

/**
 * Break pre-classified tokens into lines with configurable max words per line.
 *
 * Rules:
 * - Symbols always get their own line
 * - Flush when hitting maxWordsPerLine
 * - Flush when a primary word completes a line with non-neutral content
 * - Post-process: merge orphaned neutral-only lines with neighbors
 */
export function breakIntoLines(
  tokens: EmphasisToken[],
  maxWordsPerLine: number,
): PendingLine[] {
  const lines: PendingLine[] = [];
  let current: PendingLine = [];

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];

    // Symbols get their own line
    if (SYMBOLS.has(token.text)) {
      if (current.length > 0) {
        lines.push(current);
        current = [];
      }
      lines.push([token]);
      continue;
    }

    current.push(token);

    const shouldFlush =
      current.length >= maxWordsPerLine ||
      (token.tier !== "neutral" && current.some((t) => t.tier !== "neutral"));

    if (shouldFlush) {
      lines.push(current);
      current = [];
    }
  }

  if (current.length > 0) {
    lines.push(current);
  }

  const merged = mergeOrphanedLines(lines, maxWordsPerLine);
  return fixTrailingOrphan(merged);
}

function isAllNeutral(line: PendingLine): boolean {
  return line.every((t) => t.tier === "neutral" && !SYMBOLS.has(t.text));
}

export function mergeOrphanedLines(
  lines: PendingLine[],
  maxWordsPerLine: number,
): PendingLine[] {
  const result: PendingLine[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (isAllNeutral(line) && result.length > 0) {
      const prev = result[result.length - 1];
      if (prev.length + line.length <= maxWordsPerLine) {
        result[result.length - 1] = [...prev, ...line];
        continue;
      }
      const next = lines[i + 1];
      if (next && next.length + line.length <= maxWordsPerLine) {
        lines[i + 1] = [...line, ...next];
        continue;
      }
    }

    if (isAllNeutral(line) && result.length === 0 && lines[i + 1]) {
      const next = lines[i + 1];
      if (next.length + line.length <= maxWordsPerLine) {
        lines[i + 1] = [...line, ...next];
        continue;
      }
    }

    result.push(line);
  }

  return result;
}

/**
 * If the last line has only 1 word (orphan), redistribute the previous line's
 * last word to form a 2-word final line. Skips symbol-only lines.
 */
function fixTrailingOrphan(lines: PendingLine[]): PendingLine[] {
  if (lines.length < 2) return lines;

  const lastLine = lines[lines.length - 1];
  if (lastLine.length !== 1 || SYMBOLS.has(lastLine[0].text)) return lines;

  // Find the nearest previous non-symbol line with 2+ words
  for (let i = lines.length - 2; i >= 0; i--) {
    const prev = lines[i];
    if (prev.length >= 2 && !prev.some((t) => SYMBOLS.has(t.text))) {
      const result = [...lines];
      const donated = prev[prev.length - 1];
      result[i] = prev.slice(0, -1);
      result[lines.length - 1] = [donated, ...lastLine];
      return result;
    }
  }

  return lines;
}
