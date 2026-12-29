import fontMetricsJson from "../../../../generated/font-metrics.json";

// Pure text measurement from baked font tables (scripts/gen-font-metrics.ts),
// so caption and text boxes can be sized without a DOM. The golden fixtures
// (__fixtures__/measure-runs-golden.json) pin its output.

export type FontMetricsEntry = {
  family: string;
  weight: number;
  style: "normal" | "italic";
  unitsPerEm: number;
  ascent: number;
  descent: number;
  lineGap: number;
  capHeight: number | null;
  avgAdvance: number;
  advances: (number | null)[];
};

export type FontMetricsTable = { charset: string; fonts: FontMetricsEntry[] };

export type TextRun = {
  text: string;
  family: string;
  weight: number;
  style?: "normal" | "italic";
  sizePx: number;
  letterSpacingPx?: number;
};

export type LineFragment = { run: number; text: string; widthPx: number };
export type MeasuredLine = {
  fragments: LineFragment[];
  widthPx: number;
  heightPx: number;
};
export type MeasuredRuns = {
  lines: MeasuredLine[];
  widthPx: number;
  heightPx: number;
  estimated: boolean;
};

const ESTIMATE_EM = 0.55;
const table = fontMetricsJson as FontMetricsTable;
const charIndex = new Map<string, number>(
  [...table.charset].map((c, i) => [c, i]),
);

// Exact (family, weight, style); else the nearest weight in the family,
// preferring the same style — what the browser's font matching does.
export function findFont(
  family: string,
  weight: number,
  style: "normal" | "italic" = "normal",
): FontMetricsEntry | null {
  const same = table.fonts.filter((f) => f.family === family);
  if (same.length === 0) return null;
  const pool = same.some((f) => f.style === style)
    ? same.filter((f) => f.style === style)
    : same;
  let best = pool[0];
  for (const f of pool) {
    if (Math.abs(f.weight - weight) < Math.abs(best.weight - weight)) best = f;
  }
  return best;
}

export function measureTextWidth(
  text: string,
  run: Omit<TextRun, "text">,
): { widthPx: number; estimated: boolean } {
  const font = findFont(run.family, run.weight, run.style ?? "normal");
  const ls = run.letterSpacingPx ?? 0;
  let width = 0;
  for (const ch of text) {
    let em = ESTIMATE_EM;
    if (font != null) {
      const i = charIndex.get(ch);
      const adv = i == null ? null : font.advances[i];
      em = (adv ?? font.avgAdvance) / font.unitsPerEm;
    }
    width += em * run.sizePx + ls;
  }
  return { widthPx: width, estimated: font == null };
}

type Word = { fragments: LineFragment[]; widthPx: number; spacePx: number };

// Greedy word wrap across mixed runs. Breaks only at whitespace; a run boundary
// with no whitespace glues the two pieces into one unbreakable word. No kerning.
export function measureRuns(
  runs: TextRun[],
  opts: { maxWidthPx: number; lineHeight: number },
): MeasuredRuns {
  let estimated = false;
  const words: Word[] = [];
  let glue = false;
  runs.forEach((run, r) => {
    const parts = run.text.split(/(\s+)/);
    for (const part of parts) {
      if (part === "") continue;
      if (/^\s+$/.test(part)) {
        const space = measureTextWidth(" ", run);
        if (words.length > 0) words[words.length - 1].spacePx = space.widthPx;
        glue = false;
        continue;
      }
      const m = measureTextWidth(part, run);
      estimated ||= m.estimated;
      const frag = { run: r, text: part, widthPx: m.widthPx };
      const last = words[words.length - 1];
      if (glue && last != null) {
        last.fragments.push(frag);
        last.widthPx += m.widthPx;
      } else {
        words.push({ fragments: [frag], widthPx: m.widthPx, spacePx: 0 });
      }
      glue = true;
    }
  });

  const lineOf = (ws: Word[]): MeasuredLine => {
    const fragments: LineFragment[] = [];
    let width = 0;
    let maxSize = 0;
    ws.forEach((w, i) => {
      for (const f of w.fragments) {
        fragments.push(f);
        maxSize = Math.max(maxSize, runs[f.run].sizePx);
      }
      width += w.widthPx + (i < ws.length - 1 ? w.spacePx : 0);
    });
    return { fragments, widthPx: width, heightPx: maxSize * opts.lineHeight };
  };

  const lines: MeasuredLine[] = [];
  let current: Word[] = [];
  let currentWidth = 0;
  for (const w of words) {
    const prev = current[current.length - 1];
    const next =
      current.length === 0
        ? w.widthPx
        : currentWidth + prev.spacePx + w.widthPx;
    if (current.length > 0 && next > opts.maxWidthPx) {
      lines.push(lineOf(current));
      current = [w];
      currentWidth = w.widthPx;
    } else {
      current.push(w);
      currentWidth = next;
    }
  }
  if (current.length > 0) lines.push(lineOf(current));

  return {
    lines,
    widthPx: lines.reduce((m, l) => Math.max(m, l.widthPx), 0),
    heightPx: lines.reduce((s, l) => s + l.heightPx, 0),
    estimated,
  };
}
