import React from "react";
import { Easing, interpolate } from "remotion";

// Optional look effects on a picture item: a duotone tint and in/out transitions, set by the graphics pass from a
// pack's settings. Frame-driven only, so preview and export match. An item without `effects` renders unchanged.

export type EffectTransition =
  | { kind: "flash"; frames: number; color: string; opacity?: number }
  | { kind: "scale"; from: number; seconds: number }
  | { kind: "whip"; frames: number; color?: string; px?: number };

export type ItemEffects = {
  /** Duotone: shadows to `dark`, highlights to `light`, mixed over the picture by `amount` (0..1). */
  tint?: { dark: string; light: string; amount: number };
  enter?: EffectTransition[];
  exit?: EffectTransition[];
};

const filterId = (itemId: string, what: string) =>
  `fx-${what}-${itemId.replace(/[^a-zA-Z0-9_-]/g, "_")}`;

const rgb = (hex: string) => {
  const h = hex.replace("#", "");
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
};

type Phase = { t: EffectTransition; k: number; n: number };

/** The transitions playing at this frame, with how far in each is (k of n frames). */
const active = (
  fx: ItemEffects,
  frame: number,
  duration: number,
  fps: number,
): Phase[] => {
  const len = (t: EffectTransition) =>
    t.kind === "scale" ? Math.max(1, Math.round(t.seconds * fps)) : t.frames;
  const enter = (fx.enter ?? [])
    .map((t) => ({ t, k: frame, n: len(t) }))
    .filter((p) => p.k < p.n);
  const exit = (fx.exit ?? [])
    .map((t) => ({ t, k: frame - (duration - len(t)), n: len(t) }))
    .filter((p) => p.k >= 0);
  return [...enter, ...exit];
};

export const ItemEffectsLayer: React.FC<{
  effects: ItemEffects;
  itemId: string;
  frame: number;
  durationInFrames: number;
  fps: number;
  children: React.ReactNode;
}> = ({ effects, itemId, frame, durationInFrames, fps, children }) => {
  const phases = active(effects, frame, durationInFrames, fps);
  let scale = 1;
  let shiftX = 0;
  let blurX = 0;
  const overlays: { color: string; opacity: number }[] = [];
  for (const { t, k, n } of phases) {
    if (t.kind === "scale") {
      scale *= interpolate(k, [0, n], [t.from, 1], {
        easing: Easing.out(Easing.cubic),
        extrapolateRight: "clamp",
      });
    } else if (t.kind === "flash") {
      overlays.push({ color: t.color, opacity: t.opacity ?? 1 });
      blurX = Math.max(blurX, 24);
    } else {
      const px = t.px ?? 60;
      const p = (k + 1) / (n + 1);
      shiftX += px * (1 - p);
      blurX = Math.max(blurX, px / 2);
      if (t.color) overlays.push({ color: t.color, opacity: 0.35 });
    }
  }

  const filters = [
    effects.tint ? `url(#${filterId(itemId, "tint")})` : "",
    blurX > 0 ? `url(#${filterId(itemId, "smear")})` : "",
  ]
    .filter(Boolean)
    .join(" ");
  const tint = effects.tint;
  const [d, l] = tint ? [rgb(tint.dark), rgb(tint.light)] : [[], []];

  return (
    <>
      <svg width={0} height={0} style={{ position: "absolute" }}>
        {tint && (
          <filter
            id={filterId(itemId, "tint")}
            colorInterpolationFilters="sRGB"
          >
            <feColorMatrix
              type="matrix"
              values="0.2126 0.7152 0.0722 0 0  0.2126 0.7152 0.0722 0 0  0.2126 0.7152 0.0722 0 0  0 0 0 1 0"
              result="grey"
            />
            <feComponentTransfer in="grey" result="duo">
              <feFuncR type="table" tableValues={`${d[0]} ${l[0]}`} />
              <feFuncG type="table" tableValues={`${d[1]} ${l[1]}`} />
              <feFuncB type="table" tableValues={`${d[2]} ${l[2]}`} />
            </feComponentTransfer>
            <feComposite
              in="duo"
              in2="SourceGraphic"
              operator="arithmetic"
              k1={0}
              k2={tint.amount}
              k3={1 - tint.amount}
              k4={0}
            />
          </filter>
        )}
        {blurX > 0 && (
          <filter
            id={filterId(itemId, "smear")}
            x="-20%"
            width="140%"
            colorInterpolationFilters="sRGB"
          >
            <feGaussianBlur stdDeviation={`${blurX} 0`} />
          </filter>
        )}
      </svg>
      <div
        style={{
          position: "absolute",
          inset: 0,
          filter: filters || undefined,
          transform:
            scale !== 1 || shiftX !== 0
              ? `translateX(${shiftX}px) scale(${scale})`
              : undefined,
        }}
      >
        {children}
      </div>
      {overlays.map((o, i) => (
        <div
          // eslint-disable-next-line react/no-array-index-key
          key={i}
          style={{
            position: "absolute",
            inset: 0,
            backgroundColor: o.color,
            opacity: o.opacity,
          }}
        />
      ))}
    </>
  );
};
