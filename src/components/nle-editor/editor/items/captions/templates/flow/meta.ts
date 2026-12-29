import type { ElementMeta } from "./types";
import type { FlowLayoutProps } from "./layout";

// Word-by-word caption engine (layout, entrances, inline emphasis): body-size inline emphasis, one big
// punchline line, per-page word reveal and page entrance, and align. Sizes are px at 1080.
// These are the engine's own defaults; flow-page.tsx lays a pack's colours and glows over them.

export type CaptionProps = FlowLayoutProps & {
  align: "center" | "left";
  /** Per-word entrance: pop (1 frame), fade (5-frame soft), fadeUp (2 frames from a few px low), box (2-frame white box). */
  reveal: "pop" | "fade" | "fadeUp" | "box";
  /** Whole-page entrance: drift rises and slides the line into place. */
  pageEnter: "none" | "drift";
  driftPx: number;
  driftFrames: number;
  /** Red emphasis entrance: slice (2-frame band offset, then bloom), dim/blurred fade, or smear. */
  redEntrance: "slice" | "dimFade" | "glitch";
  redFadeFrames: number;
  bodyColor: string;
  bodyGlow: string;
  red: string;
  /** Tint for the emphasis entrance bloom/smear as "r,g,b"; unset = the default red. */
  accentRgb?: string;
  redGlow: string;
  bigGlow: string;
  fadeFrames: number;
  fadeFromOpacity: number;
};

export const captionMeta: ElementMeta<CaptionProps> = {
  id: "flow/caption",
  version: 2,
  role: "caption",
  description:
    "Captions: glowing white Inter body that pops in word by word; key words stay body size in red sans, red serif italic or white italic; one big red serif line on the punchline.",
  fonts: [
    { family: "Inter", weight: 600, style: "normal" },
    { family: "Inter", weight: 600, style: "italic" },
    { family: "Playfair Display", weight: 900, style: "italic" },
  ],
  glowPx: 24,
  maxScale: 1,
  bodyPxAt1080: 46,
  direction: { kind: "model" },
  defaults: {
    bodyFamily: "Inter",
    bodyWeight: 600,
    bodyTrackingEm: -0.02,
    bodyLineHeight: 1.04,
    bodyMaxWidthPx: 860,
    serifFamily: "Playfair Display",
    serifWeight: 900,
    serifScale: 1.12,
    bigScale: 2.3,
    afterBigScale: 0.78,
    bigLineHeight: 0.98,
    heroMaxWidthPx: 950,
    heroTrackingEm: -0.03,
    tuckEm: 0,
    breakAfter: -1,
    align: "center",
    reveal: "pop",
    pageEnter: "none",
    driftPx: 40,
    driftFrames: 8,
    redEntrance: "slice",
    redFadeFrames: 6,
    bodyColor: "#f4f4f4",
    // soft white halo (+50 luma at 9px, +12 at 50px from the letter)
    bodyGlow:
      "0 0 3px rgba(255,255,255,.6), 0 0 14px rgba(255,255,255,.55), 0 0 68px rgba(255,255,255,1), 0 0 68px rgba(255,255,255,1)",
    red: "#ff1717",
    redGlow:
      "0 0 2px #ff4040, 0 0 14px rgba(255,20,20,.85), 0 0 36px rgba(255,0,0,.5)",
    bigGlow:
      "0 0 3px #ff5050, 0 0 24px rgba(255,30,30,.85), 0 0 70px rgba(255,0,0,.5)",
    fadeFrames: 5,
    fadeFromOpacity: 0.3,
  },
};
