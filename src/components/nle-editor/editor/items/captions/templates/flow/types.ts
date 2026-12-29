import type React from "react";
export type FontKey = { family: string; weight: number; style: "normal" | "italic" };

// A coded element = metadata + a pure `layout` (text in → final line boxes out)
// + a `draw` component that renders that layout; draw must never lay out on its own.

/** red/white: v1 big lockups. accent (red sans), concept (red serif italic), term (white italic): inline, body-size. */
export type HeroTone = "red" | "white" | "accent" | "concept" | "term";
/** A hero inside one page: word indexes into the page's own tokens, inclusive. */
export type HeroMark = {
  from: number;
  to: number;
  tone: HeroTone;
  /** v2: set the range on its own big line instead of inline at body size. */
  big?: boolean;
};
export type CaptionDirection = { heroes: HeroMark[] };

export type ElementRef = {
  id: string;
  version: number;
  props?: Record<string, unknown>;
};

export type ElementMeta<P> = {
  id: string;
  version: number;
  role: "caption";
  description: string;
  fonts: FontKey[];
  /** Extra slot padding for glow that should stay clear of faces (px at 1080 wide). */
  glowPx: number;
  /** Entrances never scale past the final layout (README rule 2). */
  maxScale: 1;
  /** Body text px at 1080 wide; the backend stores fontPx from it. */
  bodyPxAt1080: number;
  /** How heroes are picked: one model call per clip, or a code rule (no model cost). */
  direction: ElementDirection;
  defaults: P;
};

export type ElementDirection =
  | { kind: "model" }
  /** Pages of ≥minWords get a hero: their last words (≤maxWords, ≤maxChars), leaving ≥minLead words before it. */
  | {
      kind: "phrase-end";
      minWords: number;
      maxWords: number;
      maxChars: number;
      minLead: number;
    };

export type LayoutWord = {
  /** Index into the page's tokens; carried words from the previous page are -1, -2… */
  token: number;
  text: string;
  /** Inline emphasis tone (flow layout); absent = plain body. */
  tone?: HeroTone;
};

export type LayoutLine = {
  kind: "body" | "hero";
  words: LayoutWord[];
  sizePx: number;
  widthPx: number;
  heightPx: number;
  marginTopPx: number;
  tone?: HeroTone;
};

export type CaptionLayout = {
  lines: LayoutLine[];
  widthPx: number;
  heightPx: number;
};

export type CaptionLayoutInput<P> = {
  tokens: string[];
  heroes: HeroMark[];
  prevTokens: string[];
  props: P;
  fontPx: number;
  compW: number;
  compH: number;
};

export type DrawToken = { text: string; startMs: number; endMs: number };

export type CaptionDrawProps<P> = {
  layout: CaptionLayout;
  tokens: DrawToken[];
  props: P;
  width: number;
  height: number;
};

export type CaptionElement<P> = {
  meta: ElementMeta<P>;
  layout: (input: CaptionLayoutInput<P>) => CaptionLayout;
  Draw: React.FC<CaptionDrawProps<P>>;
};
