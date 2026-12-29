/** Word emphasis tiers — determines font size, weight, and styling */
export type EmphasisTier = "primary" | "secondary" | "neutral";

/** Caption display mode for a segment */
export type CaptionMode = "emphasis" | "body";

/** Body sub-mode: word-by-word, line-by-line, line-by-word, or single-line
 * (strict single line, 1–4 words per page, never wraps). */
/**
 * How a caption page reveals itself.
 * - word / line-word: per-word entrance
 * - single-line: sub-splits a page into <=3-word chunks, block entrance, karaoke
 * - line: full page split into two lines, EACH line animating in on its own
 * - page: full page, all lines visible at once, entering as one block — the
 *   "line by line" look without the second line arriving late
 */
export type BodyMode = "word" | "line" | "line-word" | "single-line" | "page";

/** Input token with emphasis data and timing */
export type EmphasisToken = {
  text: string;
  startMs: number;
  endMs: number;
  tier: EmphasisTier;
  italic: boolean;
};

/** Processed word with computed layout properties */
export type LayoutWord = {
  text: string;
  tier: EmphasisTier;
  italic: boolean;
  fontSize: number;
  fontWeight: number;
  textTransform: "uppercase" | "none";
  startMs: number;
};

/** A composed line in the emphasis layout */
export type LayoutLine = {
  words: LayoutWord[];
  align: "left" | "right";
  fontSize: number;
  lineHeight: number;
};

/** Complete emphasis composition ready for rendering */
export type EmphasisComposition = {
  lines: LayoutLine[];
  totalHeight: number;
  containerPadding: number;
};
