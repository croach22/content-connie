import { Caption } from "@remotion/captions";

/**
 * Per-word token math shared by the Pages panel and page re-cutting. Each word
 * keeps its own transcript timestamp, so splitting and merging pages never has
 * to guess timing.
 */

export type CaptionWord = { word: string; startMs: number; endMs: number };

/**
 * Split caption tokens into per-word units, distributing each token's time span
 * evenly across its words (one-word ASR tokens pass through unchanged).
 */
export function toWordUnits(captions: Caption[]): CaptionWord[] {
  const units: CaptionWord[] = [];
  for (const cap of captions) {
    const words = cap.text.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;
    const span = Math.max(0, cap.endMs - cap.startMs);
    const per = span / words.length;
    words.forEach((word, i) => {
      units.push({
        word,
        startMs: cap.startMs + per * i,
        endMs: i === words.length - 1 ? cap.endMs : cap.startMs + per * (i + 1),
      });
    });
  }
  return units;
}

/**
 * Emit one Caption per word. The first token carries no leading space and every
 * other token is space-prefixed — the renderer joins tokens on that convention.
 */
export function toCaptions(units: CaptionWord[]): Caption[] {
  return units.map((u, i) => ({
    text: i === 0 ? u.word : ` ${u.word}`,
    startMs: Math.round(u.startMs),
    endMs: Math.round(u.endMs),
    timestampMs: Math.round(u.startMs),
    confidence: 1,
  }));
}

/**
 * Split a page's tokens before word `k`. `splitMs` is where the second half's
 * first word starts, which is where the page boundary goes. Null if either half
 * would be empty.
 */
export function splitPageWords(
  captions: Caption[],
  k: number,
): { first: Caption[]; second: Caption[]; splitMs: number } | null {
  const units = toWordUnits(captions);
  if (k <= 0 || k >= units.length) return null;
  return {
    first: toCaptions(units.slice(0, k)),
    second: toCaptions(units.slice(k)),
    splitMs: units[k].startMs,
  };
}

/**
 * Join two pages' tokens. `shiftMs` moves the second page's word times into the
 * first page's source-time frame — non-zero when the video was cut between them.
 */
export function mergePageWords(
  first: Caption[],
  second: Caption[],
  shiftMs: number,
): Caption[] {
  const shifted = toWordUnits(second).map((u) => ({
    ...u,
    startMs: u.startMs + shiftMs,
    endMs: u.endMs + shiftMs,
  }));
  return toCaptions([...toWordUnits(first), ...shifted]);
}
