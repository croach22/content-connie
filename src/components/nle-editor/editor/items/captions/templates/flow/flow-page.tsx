import React from "react";
import { useCurrentFrame, useVideoConfig } from "remotion";
import { ramp, wordStartFrame } from "./anim";
import { CaptionDraw } from "./caption";
import { flowLayout } from "./layout";
import { captionMeta, type CaptionProps } from "./meta";
import type { DrawToken, HeroMark } from "./types";

// One flow caption page: words pop in where they will stay, accent words in the pack's colour, and at most one
// big punchline set on a solid accent block. The look comes from the item's `flow` (captions.py writes it from a pack).

export type FlowCaption = {
  heroes: HeroMark[];
  /** this page's own props (the first page fades and drifts in) */
  page: Partial<CaptionProps>;
  accent: string;
  /** words set on the big block */
  ink: string;
  bodyColor: string;
  glow: string;
  /** a tighter, darker edge so the accent stays readable over light clothing */
  lightGlow?: string | null;
  lightShirt?: boolean;
  bodyPx: number;
  props?: Partial<CaptionProps>;
};

const SLICES = [
  [0, 0.34, -0.09],
  [0.34, 0.58, 0.07],
  [0.58, 1, -0.04],
] as const;

const rgb = (hex: string) =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(",");

export const FlowPage: React.FC<{
  flow: FlowCaption;
  tokens: DrawToken[];
  /** page centre, in composition px */
  centreY: number;
}> = ({ flow, tokens, centreY }) => {
  const frame = useCurrentFrame();
  const { fps, width: W } = useVideoConfig();
  const glow = flow.lightShirt && flow.lightGlow ? flow.lightGlow : flow.glow;
  const hasBig = flow.heroes.some((h) => h.big);
  const p = {
    ...captionMeta.defaults,
    bodyColor: flow.bodyColor,
    bodyGlow: glow,
    red: flow.accent,
    redGlow: glow,
    bigGlow: "none",
    accentRgb: rgb(flow.accent),
    ...(flow.props ?? {}),
    // on a big page the words are ink and the block under them carries the colour
    ...(hasBig ? { red: flow.ink, redGlow: "none" } : {}),
    ...flow.page,
  } as CaptionProps;
  const k = W / 1080;
  const layout = flowLayout({
    tokens: tokens.map((t) => t.text),
    heroes: flow.heroes,
    prevTokens: [],
    props: p,
    fontPx: flow.bodyPx * k,
    compW: W,
    compH: (W * 16) / 9,
  });
  const pad = 40 * k;
  const h = Math.ceil(layout.heightPx + 2 * pad);
  const w = Math.min(W - 60 * k, Math.ceil(layout.widthPx + 2 * pad));
  const left =
    p.align === "left"
      ? Math.max(40 * k, Math.min(90 * k, W - 40 * k - w))
      : (W - w) / 2;
  const total = layout.lines.reduce((a, l) => a + l.marginTopPx + l.heightPx, 0);
  let y = (h - total) / 2;
  const blocks: React.ReactNode[] = [];
  layout.lines.forEach((l, n) => {
    y += l.marginTopPx;
    if (l.kind === "hero") {
      const s0 = wordStartFrame(tokens, l.words[0].token, fps);
      const g = frame - Math.ceil(s0);
      const padX = 0.2 * l.sizePx;
      const x = p.align === "left" ? 0 : (w - l.widthPx) / 2;
      const rect = {
        position: "absolute" as const,
        left: x - padX,
        top: y + 0.06 * l.heightPx,
        width: l.widthPx + 2 * padX,
        height: 0.88 * l.heightPx,
      };
      if (frame >= s0) {
        const bloom = 1 - ramp(frame, s0 + 2, p.redFadeFrames);
        blocks.push(
          g < 2 ? (
            SLICES.map(([a, b, dx], i) => (
              <div
                key={`${n}-${i}`}
                style={{
                  ...rect,
                  background: flow.accent,
                  borderRadius: 6,
                  clipPath: `inset(${a * 100}% 0 ${(1 - b) * 100}% 0)`,
                  transform: `translateX(${(g === 0 ? dx : -dx * 0.5) * l.sizePx}px)`,
                }}
              />
            ))
          ) : (
            <div
              key={n}
              style={{
                ...rect,
                background: flow.accent,
                borderRadius: 6,
                boxShadow: `0 6px 24px rgba(${rgb(flow.ink)},.35)${
                  bloom > 0
                    ? `, 0 0 ${60 * bloom}px rgba(${rgb(flow.accent)},${0.9 * bloom})`
                    : ""
                }`,
              }}
            />
          ),
        );
      }
    }
    y += l.heightPx;
  });
  return (
    <div
      style={{
        position: "absolute",
        left,
        top: centreY - h / 2,
        width: w,
        height: h,
      }}
    >
      {blocks}
      <CaptionDraw layout={layout} tokens={tokens} props={p} width={w} height={h} />
    </div>
  );
};
