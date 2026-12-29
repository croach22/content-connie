// Token math for the Pages view. A page's text is a flat
// Caption[] of per-word tokens whose own start/end drive word-by-word highlighting; these keep
// that structure right as a page's text is edited.
import { Caption } from "@remotion/captions";
import {
  toCaptions,
  toWordUnits,
} from "@/components/nle-editor/editor/items/captions/page-words";
import type { CaptionsItem } from "@/components/nle-editor/editor/items/captions/captions-item-type";
import {
  lineStarts,
  pageLines,
} from "@/components/nle-editor/editor/items/captions/create-context-aware-captions";

// Rebuild a page's tokens from edited text: same word count keeps each word's timing (typo
// fix); otherwise words spread evenly over the page. An empty edit returns the old tokens.
export function retokenizePage(
  oldCaptions: Caption[],
  text: string,
  windowStartMs: number,
  windowEndMs: number,
): Caption[] {
  const newWords = text.trim().split(/\s+/).filter(Boolean);
  if (newWords.length === 0) return oldCaptions;

  const oldUnits = toWordUnits(oldCaptions);

  if (newWords.length === oldUnits.length) {
    return toCaptions(
      newWords.map((word, i) => ({
        word,
        startMs: oldUnits[i].startMs,
        endMs: oldUnits[i].endMs,
      })),
    );
  }

  // 1ms inset keeps tokens strictly inside the page window, so float rounding can't push the
  // first/last word outside a >=/<= window filter.
  const start = windowStartMs + 1;
  const end = Math.max(start + 1, windowEndMs - 1);
  const per = (end - start) / newWords.length;
  return toCaptions(
    newWords.map((word, i) => ({
      word,
      startMs: start + per * i,
      endMs: i === newWords.length - 1 ? end : start + per * (i + 1),
    })),
  );
}

// Per-word tokens for a brand-new page spanning [startMs, endMs].
export function seedPageCaptions(
  text: string,
  startMs: number,
  endMs: number,
): Caption[] {
  return retokenizePage([], text, startMs, endMs);
}

type PageLineSettings = Pick<
  CaptionsItem,
  "bodyMode" | "exactPage" | "lineBreaks" | "maxCharsPerLine"
>;

const isMultiLine = (item: PageLineSettings) =>
  item.bodyMode !== "word" && item.bodyMode !== "single-line";

/** A page's text as the Pages panel shows it: one row line per on-screen line. */
export function pageDisplayText(
  captions: Caption[],
  item: PageLineSettings,
): string {
  const tokens = captions
    .map((c) => ({ text: c.text.trim() }))
    .filter((t) => t.text);
  const lines = isMultiLine(item)
    ? pageLines(tokens, {
        bodyMode: item.bodyMode,
        lineBreaks: item.exactPage ? item.lineBreaks : undefined,
        maxCharsPerLine: item.exactPage ? item.maxCharsPerLine : undefined,
      })
    : null;
  return (lines ?? [tokens])
    .map((line) => line.map((t) => t.text).join(" "))
    .join("\n");
}

// Line breaks typed into a row: undefined when they match the automatic ones (so style changes
// keep re-flowing them), else the word index where each typed line starts.
export function typedLineBreaks(
  text: string,
  tokens: Caption[],
  item: PageLineSettings,
): number[] | undefined {
  if (!isMultiLine(item)) return undefined;
  const typed = lineStarts(
    text
      .split("\n")
      .map((line) => line.trim().split(/\s+/).filter(Boolean))
      .filter((line) => line.length > 0),
  );
  const auto = pageLines(
    tokens.map((t) => ({ text: t.text.trim() })),
    {
      bodyMode: item.bodyMode,
      maxCharsPerLine: item.exactPage ? item.maxCharsPerLine : undefined,
    },
  );
  const autoStarts = auto ? lineStarts(auto) : [];
  const same =
    typed.length === autoStarts.length &&
    typed.every((b, i) => b === autoStarts[i]);
  return same ? undefined : typed;
}
