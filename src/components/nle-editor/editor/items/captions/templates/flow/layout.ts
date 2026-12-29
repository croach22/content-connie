import { measureTextWidth } from "./measure-runs";
import type {
  CaptionLayout,
  CaptionLayoutInput,
  HeroTone,
  LayoutLine,
  LayoutWord,
} from "./types";

// Shared inline-emphasis layout: body words wrap into lines, emphasised words keep
// body size in their own face, and at most one `big` range takes its own line,
// optionally as a lockup (body lines tucked into it by `tuckEm`).

export type FlowLayoutProps = {
  bodyFamily: string;
  bodyWeight: number;
  bodyTrackingEm: number;
  bodyLineHeight: number;
  bodyMaxWidthPx: number;
  serifFamily: string;
  serifWeight: number;
  /** Inline serif size relative to body (serif x-height is smaller). */
  serifScale: number;
  /** Big hero size relative to body, shrunk to fit bodyMaxWidthPx. */
  bigScale: number;
  /** Body words after a big hero, relative to body. */
  afterBigScale: number;
  bigLineHeight: number;
  /** Max width of the big line (wider than body), px at 1080. */
  heroMaxWidthPx: number;
  heroTrackingEm: number;
  /** Lockup overlap: body lines tuck into the big line by this many body sizes. */
  tuckEm: number;
  /** Force a line break after this page token (clause split); -1 = none. */
  breakAfter: number;
};

export type FlowFace = {
  family: string;
  weight: number;
  style: "normal" | "italic";
  scale: number;
};

/** The face a word is set in: one place, so layout and draw always agree. */
export function flowFace(p: FlowLayoutProps, tone?: HeroTone): FlowFace {
  if (tone === "concept" || tone === "red" || tone === "white")
    return {
      family: p.serifFamily,
      weight: p.serifWeight,
      style: "italic",
      scale: p.serifScale,
    };
  if (tone === "term")
    return {
      family: p.bodyFamily,
      weight: p.bodyWeight,
      style: "italic",
      scale: 1,
    };
  return {
    family: p.bodyFamily,
    weight: p.bodyWeight,
    style: "normal",
    scale: 1,
  };
}

export function flowLayout<P extends FlowLayoutProps>(
  input: CaptionLayoutInput<P>,
): CaptionLayout {
  const { tokens, props: p, fontPx, compW } = input;
  const k = compW / 1080;
  const maxW = Math.min(p.bodyMaxWidthPx * k, compW - 120 * k);
  const toneOf = (i: number) =>
    input.heroes.find((h) => !h.big && i >= h.from && i <= h.to)?.tone;
  const big = input.heroes.find(
    (h) => h.big && h.from >= 0 && h.to >= h.from && h.to < tokens.length,
  );
  const width = (w: LayoutWord, size: number) => {
    const f = flowFace(p, w.tone);
    const px = size * f.scale;
    return measureTextWidth(w.text, {
      family: f.family,
      weight: f.weight,
      style: f.style,
      sizePx: px,
      letterSpacingPx: p.bodyTrackingEm * px,
    }).widthPx;
  };
  const space = (size: number) =>
    measureTextWidth(" ", {
      family: p.bodyFamily,
      weight: p.bodyWeight,
      sizePx: size,
    }).widthPx;

  // Greedy wrap; a forced break after `breakAfter` splits a clause onto line 2.
  const wrap = (words: LayoutWord[], size: number): LayoutLine[] => {
    const lines: LayoutLine[] = [];
    let cur: LayoutWord[] = [];
    let curW = 0;
    const flush = () => {
      if (cur.length === 0) return;
      lines.push({
        kind: "body",
        words: cur,
        sizePx: size,
        widthPx: curW,
        heightPx: size * p.bodyLineHeight,
        marginTopPx: 0,
      });
      cur = [];
      curW = 0;
    };
    for (const w of words) {
      const ww = width(w, size);
      const add = cur.length ? space(size) + ww : ww;
      if (cur.length && curW + add > maxW) flush();
      curW += cur.length ? space(size) + ww : ww;
      cur.push(w);
      if (w.token === p.breakAfter) flush();
    }
    flush();
    return lines;
  };

  const words: LayoutWord[] = tokens.map((text, token) => ({
    token,
    text,
    tone: toneOf(token),
  }));
  let lines: LayoutLine[];
  if (big == null) {
    lines = wrap(words, fontPx);
  } else {
    const heroWords = words
      .filter((w) => w.token >= big.from && w.token <= big.to)
      .map((w) => ({ ...w, tone: big.tone }));
    const face = flowFace(p, big.tone);
    const text = heroWords.map((w) => w.text).join(" ");
    const at100 = measureTextWidth(text, {
      family: face.family,
      weight: face.weight,
      style: face.style,
      sizePx: 100,
      letterSpacingPx: p.heroTrackingEm * 100,
    }).widthPx;
    const heroMaxW = Math.min(p.heroMaxWidthPx * k, compW - 60 * k);
    const size = Math.min(fontPx * p.bigScale, (100 * heroMaxW) / at100);
    const heroLine: LayoutLine = {
      kind: "hero",
      words: heroWords,
      sizePx: size,
      // the italic overhang stays inside the line
      widthPx: (at100 * size) / 100 + 0.08 * size,
      heightPx: size * p.bigLineHeight,
      marginTopPx: 0,
      tone: big.tone,
    };
    const before = wrap(
      words.filter((w) => w.token < big.from),
      fontPx,
    );
    const after = wrap(
      words.filter((w) => w.token > big.to),
      fontPx * p.afterBigScale,
    );
    if (before.length) heroLine.marginTopPx = -p.tuckEm * fontPx;
    if (after.length)
      after[0] = { ...after[0], marginTopPx: -p.tuckEm * fontPx };
    lines = [...before, heroLine, ...after];
  }
  return {
    lines,
    widthPx: lines.reduce((m, l) => Math.max(m, l.widthPx), 0),
    heightPx: lines.reduce((s, l) => s + l.heightPx + l.marginTopPx, 0),
  };
}
