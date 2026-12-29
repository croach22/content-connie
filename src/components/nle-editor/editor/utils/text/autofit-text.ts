import { measureText } from "@remotion/layout-utils";
import { turnFontStyleIntoCss } from "../../inspector/controls/font-style-controls/font-style-controls";
import { FontStyle } from "../../items/text/text-item-type";

// Deterministic autofit for text cards. Given the text and a wrap box, it wraps
// at word boundaries, then shrinks the font toward a floor until the text fits
// within `maxLines`. Line *balancing* is handled visually by `text-wrap:
// balance` in the renderer; this engine owns the size + line-count math so the
// stored `fontSize` / `width` / `height` are correct for the current text.

export type FitInput = {
  text: string;
  /** Wrap box width in px. */
  maxWidth: number;
  maxLines: number;
  /** Starting font size in px. */
  baseFontSize: number;
  /** Shrink floor in px. */
  minFontSize: number;
  fontFamily: string;
  fontStyle: FontStyle;
  lineHeight: number;
  letterSpacing: number;
  textTransform?: "uppercase" | "none";
};

export type FitResult = {
  fontSize: number;
  /** Fitted content width (<= maxWidth), px. */
  width: number;
  /** Total block height, px. */
  height: number;
  lineCount: number;
};

const applyCase = (text: string, transform?: "uppercase" | "none") =>
  transform === "uppercase" ? text.toUpperCase() : text;

const lineWidth = (text: string, fontSize: number, input: FitInput): number => {
  try {
    const { width } = measureText({
      text: text === "" ? " " : applyCase(text, input.textTransform),
      fontSize,
      fontFamily: input.fontFamily,
      fontWeight: input.fontStyle.weight,
      additionalStyles: {
        display: "inline",
        whiteSpace: "pre",
        letterSpacing: `${input.letterSpacing}px`,
        ...turnFontStyleIntoCss(input.fontStyle),
      },
    });
    return width;
  } catch {
    // measureText can throw if the font isn't ready; approximate.
    return text.length * fontSize * 0.55;
  }
};

/** Greedy word-wrap at a given font size, honoring explicit newlines. */
const wrapLines = (fontSize: number, input: FitInput): string[] => {
  const out: string[] = [];
  for (const paragraph of input.text.split("\n")) {
    const words = paragraph.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      out.push("");
      continue;
    }
    let line = "";
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (line && lineWidth(candidate, fontSize, input) > input.maxWidth) {
        out.push(line);
        line = word;
      } else {
        line = candidate;
      }
    }
    if (line) out.push(line);
  }
  return out.length > 0 ? out : [""];
};

export type LayoutInput = Omit<
  FitInput,
  "maxLines" | "baseFontSize" | "minFontSize"
> & { fontSize: number };

// Wrap text at `maxWidth` WITHOUT shrinking the font, and return the tight
// content box (widest wrapped line × total line height). This is the box a text
// item hugs: the caller adds padding around it. Font size is fixed — longer
// text simply wraps to more lines and the box grows taller.
export const layoutText = (input: LayoutInput): FitResult => {
  const fitInput: FitInput = {
    ...input,
    maxLines: Number.MAX_SAFE_INTEGER,
    baseFontSize: input.fontSize,
    minFontSize: input.fontSize,
  };
  const lines = wrapLines(input.fontSize, fitInput);
  const width = Math.min(
    input.maxWidth,
    Math.ceil(
      Math.max(...lines.map((l) => lineWidth(l, input.fontSize, fitInput)), 1),
    ),
  );
  const height = Math.round(lines.length * input.fontSize * input.lineHeight);
  return { fontSize: input.fontSize, width, height, lineCount: lines.length };
};

export const fitText = (input: FitInput): FitResult => {
  const step = Math.max(1, Math.round(input.baseFontSize * 0.04));
  let fontSize = Math.max(input.minFontSize, input.baseFontSize);
  let lines = wrapLines(fontSize, input);

  // Shrink until the block fits within maxLines, or we hit the floor. At the
  // floor we accept extra lines rather than shrink below readable.
  while (lines.length > input.maxLines && fontSize > input.minFontSize) {
    fontSize = Math.max(input.minFontSize, fontSize - step);
    lines = wrapLines(fontSize, input);
  }

  const width = Math.min(
    input.maxWidth,
    Math.ceil(Math.max(...lines.map((l) => lineWidth(l, fontSize, input)), 1)),
  );
  const height = Math.round(lines.length * fontSize * input.lineHeight);

  return { fontSize, width, height, lineCount: lines.length };
};
