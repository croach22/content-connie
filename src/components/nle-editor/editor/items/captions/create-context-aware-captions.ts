import type { Caption } from "@remotion/captions";

type TikTokToken = { text: string; fromMs: number; toMs: number };
type TikTokPage = {
  text: string;
  startMs: number;
  tokens: TikTokToken[];
  durationMs: number;
};

// --- Sentence-first segmentation ---
// Priority: sentence endings > long pauses > clause breaks > safety caps
// Short pauses from cut points do NOT create page breaks.

const LONG_PAUSE_MS = 1000; // only break on pauses that suggest a real topic shift
const MAX_PAGE_MS = 3000;
const MIN_PAGE_MS = 800;
const CLAUSE_BREAK_MIN_MS = 1500;
const MAX_WORDS_PER_PAGE = 6;

const SENTENCE_END_RE = /[.?!]$/;
const CLAUSE_BREAK_RE = /[,;:—–]$/;

// Single Line: 1–4 words, ~20 char cap so a page fits one line at a constant
// size without wrapping.
const SINGLE_LINE_MAX_WORDS = 4;
const SINGLE_LINE_MAX_CHARS = 20;

// The max-characters setting for new captions and for styles saved without one.
// Same as Single Line's built-in cap, so the default look holds.
export const DEFAULT_MAX_CHARS_PER_LINE = SINGLE_LINE_MAX_CHARS;

// Lines on a multi-line page when the style sets none.
export const DEFAULT_LINES_PER_PAGE = 2;

function buildPage(tokens: TikTokToken[]): TikTokPage {
  const text = tokens.map((t) => t.text).join(" ");
  const startMs = tokens[0].fromMs;
  const lastToken = tokens[tokens.length - 1];
  const durationMs = lastToken.toMs - startMs;
  return { text, startMs, tokens, durationMs };
}

// Greedily pack words into lines of at most `maxChars` characters (and
// `maxWords` words). A word longer than the limit gets a line to itself. Shared
// with the renderer so a page wraps exactly where pagination assumed it would.
export function packLines<T extends { text: string }>(
  tokens: T[],
  maxChars: number,
  maxWords = Number.POSITIVE_INFINITY,
): T[][] {
  const lines: T[][] = [];
  let current: T[] = [];
  let width = 0;
  for (const token of tokens) {
    const len = token.text.trim().length;
    if (
      current.length > 0 &&
      (current.length >= maxWords || width + 1 + len > maxChars)
    ) {
      lines.push(current);
      current = [];
      width = 0;
    }
    width += (current.length > 0 ? 1 : 0) + len;
    current.push(token);
  }
  if (current.length > 0) lines.push(current);
  return lines;
}

// Cut tokens into lines before each word position in `breaks` (sorted, each
// strictly inside the page). Positions out of range are ignored.
function splitAtBreaks<T>(tokens: T[], breaks: number[]): T[][] {
  const lines: T[][] = [];
  let start = 0;
  for (const b of [...new Set(breaks)].sort((a, c) => a - c)) {
    if (b <= start || b >= tokens.length) continue;
    lines.push(tokens.slice(start, b));
    start = b;
  }
  lines.push(tokens.slice(start));
  return lines;
}

/** A page cut at its manual line breaks; null when it has none to apply. */
export function manualLines<T extends { text: string }>(
  tokens: T[],
  lineBreaks: number[] | undefined,
): T[][] | null {
  if (!lineBreaks || tokens.length === 0) return null;
  if (tokens.some((t) => /\s/.test(t.text.trim()))) return null;
  return splitAtBreaks(tokens, lineBreaks);
}

/**
 * The lines a multi-line page is drawn in, or null when the browser wraps it.
 * Shared by the renderer and the Pages panel so both show the same lines.
 * Manual `lineBreaks` (word positions) win, then the character setting, then
 * Line by Line's halves. Breaks only apply to one-word tokens.
 */
export function pageLines<T extends { text: string }>(
  tokens: T[],
  opts: {
    bodyMode?: string;
    lineBreaks?: number[];
    maxCharsPerLine?: number;
  },
): T[][] | null {
  const mode = opts.bodyMode ?? "line-word";
  if (tokens.length === 0 || mode === "word" || mode === "single-line") {
    return null;
  }
  const manual = manualLines(tokens, opts.lineBreaks);
  if (manual) return manual;
  if (opts.maxCharsPerLine) return packLines(tokens, opts.maxCharsPerLine);
  if (mode === "line") {
    if (tokens.length <= 1) return [tokens];
    const half = Math.ceil(tokens.length / 2);
    return [tokens.slice(0, half), tokens.slice(half)];
  }
  return null;
}

/** Word positions where each line after the first starts. */
export function lineStarts(lines: { length: number }[]): number[] {
  const starts: number[] = [];
  let count = 0;
  for (const line of lines.slice(0, -1)) {
    count += line.length;
    starts.push(count);
  }
  return starts;
}

// --- Single-line: fit WITHIN a multi-line page (never re-paginates) ---
// Without a character setting, Single Line keeps the multi-line pages and
// greedily packs each into single-lines (≤4 words / ~20 chars). A short
// trailing line ("orphan") is a normal caption look, so it isn't balanced away.
function splitPageIntoSingleLines(page: TikTokPage): TikTokPage[] {
  return packLines(
    page.tokens,
    SINGLE_LINE_MAX_CHARS,
    SINGLE_LINE_MAX_WORDS,
  ).map(buildPage);
}

// Split a natural segment into balanced pages when it exceeds the word cap.
// Rather than greedy-filling (15 words -> 6, 6, 3), we spread tokens evenly
// across ceil(n / maxWords) pages (15 -> 5, 5, 5) so no page is left an orphan
// and dwell times stay consistent. Extra tokens land on the earliest pages.
function splitEvenly(tokens: TikTokToken[], maxWords: number): TikTokToken[][] {
  if (tokens.length <= maxWords) {
    return [tokens];
  }
  const pageCount = Math.ceil(tokens.length / maxWords);
  const baseSize = Math.floor(tokens.length / pageCount);
  let remainder = tokens.length % pageCount;
  const groups: TikTokToken[][] = [];
  let idx = 0;
  for (let p = 0; p < pageCount; p++) {
    const size = baseSize + (remainder > 0 ? 1 : 0);
    if (remainder > 0) remainder--;
    groups.push(tokens.slice(idx, idx + size));
    idx += size;
  }
  return groups;
}

// Drop trailing end-punctuation from a displayed word: . , ? ! ; : — but keep
// apostrophes/hyphens so "you'd" / "40-minute" stay intact. Shared by the
// generation write path and the live preview so they can't drift.
export function stripDisplayPunctuation(text: string): string {
  return text.replace(/[.,!?;:]+$/, "");
}

// Strip page token text (the clean short-form look). Runs AFTER pagination so
// sentence/clause breaks still read the raw punctuation; only display changes.
function stripPagePunctuation(pages: TikTokPage[]): TikTokPage[] {
  return pages.map((p) => {
    const tokens = p.tokens.map((t) => ({
      ...t,
      text: stripDisplayPunctuation(t.text),
    }));
    return { ...p, tokens, text: tokens.map((t) => t.text).join(" ") };
  });
}

// How a natural segment is cut into pages, and whether a short segment may be
// folded into the previous page. Default: balanced ≤6-word pages. With a
// character setting: pages of `lines` lines of ≤ maxChars each.
type PageFit = {
  split: (tokens: TikTokToken[]) => TikTokToken[][];
  canMerge: (prev: TikTokToken[], next: TikTokToken[]) => boolean;
};

const WORD_FIT: PageFit = {
  split: (tokens) => splitEvenly(tokens, MAX_WORDS_PER_PAGE),
  canMerge: (prev, next) => prev.length + next.length <= MAX_WORDS_PER_PAGE,
};

function charFit(maxChars: number, lines: number): PageFit {
  const split = (tokens: TikTokToken[]) => {
    const packed = packLines(tokens, maxChars);
    const pages: TikTokToken[][] = [];
    for (let i = 0; i < packed.length; i += lines) {
      pages.push(packed.slice(i, i + lines).flat());
    }
    return pages;
  };
  return {
    split,
    canMerge: (prev, next) => split([...prev, ...next]).length === 1,
  };
}

// The canonical pagination: sentence-first, then the page fit. This is the
// single source of truth for what a "page" is in every mode.
function buildMultiLinePages(
  captions: Caption[],
  fit: PageFit = WORD_FIT,
): TikTokPage[] {
  const pages: TikTokPage[] = [];
  let currentTokens: TikTokToken[] = [];

  for (let i = 0; i < captions.length; i++) {
    const cap = captions[i];
    const token: TikTokToken = {
      text: cap.text,
      fromMs: cap.startMs,
      toMs: cap.endMs,
    };
    currentTokens.push(token);

    const pageStartMs = currentTokens[0].fromMs;
    const pageDurationMs = token.toMs - pageStartMs;
    const isLast = i === captions.length - 1;
    const nextCap = captions[i + 1];

    let shouldBreak = false;

    // 1. Sentence ending — primary break signal
    if (SENTENCE_END_RE.test(cap.text.trim())) {
      shouldBreak = true;
    }

    // 2. Long pause (1s+) — real topic shift, not just a removed pause
    if (
      !shouldBreak &&
      !isLast &&
      nextCap.startMs - cap.endMs > LONG_PAUSE_MS
    ) {
      shouldBreak = true;
    }

    // 3. Clause break if page already > 1.5s — split long sentences naturally
    if (
      !shouldBreak &&
      pageDurationMs >= CLAUSE_BREAK_MIN_MS &&
      CLAUSE_BREAK_RE.test(cap.text.trim())
    ) {
      shouldBreak = true;
    }

    // 4. Safety cap — force break on duration. The word-count cap is no longer
    //    an inline break: a long natural run is kept whole here and balanced
    //    into even pages at flush time (see splitEvenly below).
    if (!shouldBreak && pageDurationMs >= MAX_PAGE_MS) {
      shouldBreak = true;
    }

    if (shouldBreak || isLast) {
      // Cut the natural segment into pages that fit.
      const groups = fit.split(currentTokens);
      const firstPage = buildPage(groups[0]);

      // Merge a short single-page segment into the previous page to avoid
      // orphans — but only when the result still fits, so a run of short
      // fragments can't balloon a page.
      const prev = pages[pages.length - 1];
      if (
        groups.length === 1 &&
        firstPage.durationMs < MIN_PAGE_MS &&
        pages.length > 0 &&
        !isLast &&
        fit.canMerge(prev.tokens, groups[0])
      ) {
        pages[pages.length - 1] = buildPage([...prev.tokens, ...groups[0]]);
      } else {
        for (const group of groups) {
          pages.push(buildPage(group));
        }
      }

      currentTokens = [];
    }
  }

  return pages;
}

export function createContextAwareCaptions(
  captions: Caption[],
  opts?: {
    singleLine?: boolean;
    stripPunctuation?: boolean;
    exact?: boolean;
    /** Pages of 1 (Single Line) or `linesPerPage` lines of at most this many characters. */
    maxCharsPerLine?: number;
    linesPerPage?: number;
  },
): {
  pages: TikTokPage[];
} {
  if (captions.length === 0) {
    return { pages: [] };
  }

  // `exact`: the tokens already are one page (an item flagged exactPage), shown
  // as-is in every mode. Otherwise paginate: multi-line pages, and single-line
  // splits each of them into lines that fit — the path generation uses, and the
  // render fallback for pages saved before exactPage existed.
  if (opts?.exact) {
    const page = buildPage(
      captions.map((c) => ({ text: c.text, fromMs: c.startMs, toMs: c.endMs })),
    );
    return {
      pages: opts.stripPunctuation ? stripPagePunctuation([page]) : [page],
    };
  }
  const maxChars = opts?.maxCharsPerLine;
  const pages = maxChars
    ? buildMultiLinePages(
        captions,
        charFit(
          maxChars,
          opts?.singleLine ? 1 : (opts?.linesPerPage ?? DEFAULT_LINES_PER_PAGE),
        ),
      )
    : opts?.singleLine
      ? buildMultiLinePages(captions).flatMap(splitPageIntoSingleLines)
      : buildMultiLinePages(captions);

  return {
    pages: opts?.stripPunctuation ? stripPagePunctuation(pages) : pages,
  };
}
