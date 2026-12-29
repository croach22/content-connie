import React from "react";
import { useCurrentFrame, useVideoConfig } from "remotion";
import { ramp, wordStartFrame } from "./anim";
import { flowFace } from "./layout";
import type { CaptionDrawProps, HeroTone, LayoutLine } from "./types";
import type { CaptionProps } from "./meta";

// Draws a caption page from flowLayout. Words appear in their final
// slots (no reflow); only the whole page may drift in (pageEnter). Red emphasis enters per `redEntrance`: slice (horizontal bands
// offset for 2 frames, then a blur-to-sharp bloom) by default. Effects live in the glow padding.

const SLICES = [
  [0, 0.34, -0.09],
  [0.34, 0.58, 0.07],
  [0.58, 1, -0.04],
] as const;

const isRed = (t?: HeroTone) =>
  t === "accent" || t === "concept" || t === "red";

export const CaptionDraw: React.FC<CaptionDrawProps<CaptionProps>> = ({
  layout,
  tokens,
  props: p,
  width,
  height,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  // emphasis entrance tint; unset keeps the default red
  const a1 = p.accentRgb ?? "255,40,40";
  const a2 = p.accentRgb ?? "255,20,20";
  // box reveal marks quoted speech: only words inside quote marks (all words if the page has none)
  const quoted: boolean[] = [];
  const firstQ = tokens.find((t) => /["\u201c\u201d]/.test(t.text))?.text ?? "";
  let open = !/^["\u201c]/.test(firstQ) && /["\u201d]\W*$/.test(firstQ); // page continues a quote
  for (const t of tokens) {
    const q = (t.text.match(/["\u201c\u201d]/g) ?? []).length;
    quoted.push(open || q > 0);
    if (q % 2 === 1) open = !open;
  }
  const anyQuote = tokens.some((t) => /["\u201c\u201d]/.test(t.text));

  const word = (
    text: string,
    token: number,
    tone: HeroTone | undefined,
    sizePx: number,
    big: boolean,
  ) => {
    const s = wordStartFrame(tokens, token, fps);
    const g = frame - Math.ceil(s);
    const face = flowFace(p, tone);
    const red = isRed(tone);
    const color = red ? p.red : p.bodyColor;
    const glow = big && red ? p.bigGlow : red ? p.redGlow : p.bodyGlow;
    let opacity = frame >= s ? 1 : 0;
    let textShadow = glow;
    let filter: string | undefined;
    let slices = false;
    let boxed = false;
    let transform: string | undefined;
    if (frame >= s && red && p.redEntrance === "slice") {
      if (g < 2) {
        slices = true;
      } else {
        const t = ramp(frame, s + 2, p.redFadeFrames);
        filter = t < 1 ? `blur(${(1 - t) * (big ? 6 : 3)}px)` : undefined;
        const bloom = 1 - t;
        textShadow =
          bloom > 0
            ? `${glow}, 0 0 ${(big ? 60 : 30) * bloom}px rgba(${a1},${0.9 * bloom}), 0 ${0.12 * bloom}em ${4 * bloom}px rgba(${a2},${0.6 * bloom})`
            : glow;
      }
    } else if (frame >= s && red && p.redEntrance === "dimFade") {
      const t = ramp(frame, s, p.redFadeFrames);
      opacity = 0.35 + 0.65 * t;
      filter = t < 1 ? `blur(${(1 - t) * (big ? 10 : 5)}px)` : undefined;
      textShadow =
        t < 1 ? `0 0 ${2 + 10 * t}px rgba(${a1},${0.3 + 0.5 * t})` : glow;
    } else if (frame >= s && red && g < 3) {
      if (tone === "accent" && !big) {
        filter = `blur(${g === 0 ? 4 : g === 1 ? 2 : 0.5}px)`;
      } else if (g === 0) {
        opacity = 0.85;
        textShadow = [6, 14, 24, 36]
          .map(
            (x, i) => `${x}px 0 ${2 + i * 2}px rgba(${a2},${0.7 - i * 0.15})`,
          )
          .join(", ");
        filter = "blur(1.5px)";
      } else {
        textShadow = `${glow}, ${[0.3, 0.6, 0.9]
          .map(
            (y, i) =>
              `0 ${-y}em 1px rgba(${a2},${(0.75 - i * 0.22) * (g === 1 ? 1 : 0.6)})`,
          )
          .join(", ")}`;
      }
    } else if (frame >= s && p.reveal === "fade" && !red) {
      const t = ramp(frame, s, p.fadeFrames);
      opacity = p.fadeFromOpacity + (1 - p.fadeFromOpacity) * t;
      textShadow = t > 0.05 ? glow : "none";
    } else if (frame >= s && p.reveal === "fadeUp" && !red) {
      const t = ramp(frame, s, 2);
      opacity = 0.4 + 0.6 * t;
      transform = `translateY(${((1 - t) * 0.14).toFixed(3)}em)`;
    } else if (
      frame >= s &&
      p.reveal === "box" &&
      g < 2 &&
      (!anyQuote || quoted[token])
    ) {
      boxed = true;
    }
    const style: React.CSSProperties = {
      display: "inline-block",
      whiteSpace: "pre",
      fontFamily: `'${face.family}', ${face.family === p.serifFamily ? "serif" : "sans-serif"}`,
      fontWeight: face.weight,
      fontStyle: face.style,
      fontSize: sizePx * face.scale,
      letterSpacing: `${big ? p.heroTrackingEm : p.bodyTrackingEm}em`,
      color,
      opacity,
      textShadow,
      filter,
      paddingRight: face.style === "italic" ? "0.04em" : undefined,
      transform,
    };
    if (boxed) {
      return (
        <span
          style={{
            ...style,
            color: "transparent",
            textShadow: "none",
            background: p.bodyColor,
            boxShadow: `0 0 0 0.06em ${p.bodyColor}`,
          }}
        >
          {text}
        </span>
      );
    }
    if (slices) {
      return (
        <span
          style={{
            ...style,
            position: "relative",
            color: "transparent",
            textShadow: "none",
          }}
        >
          {text}
          {SLICES.map(([a, b, dx], i) => (
            <span
              key={i}
              style={{
                position: "absolute",
                left: 0,
                top: 0,
                color,
                textShadow: glow,
                clipPath: `inset(${a * 100}% -20% ${(1 - b) * 100}% -20%)`,
                transform: `translateX(${(g === 0 ? dx : -dx * 0.5).toFixed(3)}em)`,
              }}
            >
              {text}
            </span>
          ))}
        </span>
      );
    }
    return <span style={style}>{text}</span>;
  };

  const line = (l: LayoutLine, key: number) => (
    <div
      key={key}
      style={{
        whiteSpace: "nowrap",
        lineHeight: `${l.heightPx}px`,
        height: l.heightPx,
        marginTop: l.marginTopPx,
        // lockups draw the white body over the big red line
        position: "relative",
        zIndex: l.kind === "hero" ? 0 : 1,
        fontFamily: `'${p.bodyFamily}', sans-serif`,
        fontWeight: p.bodyWeight,
        fontSize: l.sizePx,
        letterSpacing: `${p.bodyTrackingEm}em`,
      }}
    >
      {/* unspoken words take no room, so a centred line stays centred as it fills */}
      {l.words
        .filter((w) => frame >= wordStartFrame(tokens, w.token, fps))
        .map((w, i) => (
          <React.Fragment key={i}>
            {i > 0 ? " " : ""}
            {word(
              w.text,
              w.token,
              l.kind === "hero" ? l.tone : w.tone,
              l.sizePx,
              l.kind === "hero",
            )}
          </React.Fragment>
        ))}
    </div>
  );

  const drift = p.pageEnter === "drift" ? 1 - ramp(frame, 0, p.driftFrames) : 0;
  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        opacity: 1 - 0.5 * drift,
        transform:
          drift > 0
            ? `translate(${(-drift * p.driftPx).toFixed(1)}px, ${(drift * p.driftPx).toFixed(1)}px)`
            : undefined,
        width,
        height,
        display: "flex",
        flexDirection: "column",
        alignItems: p.align === "left" ? "flex-start" : "center",
        justifyContent: "center",
      }}
    >
      {layout.lines.map(line)}
    </div>
  );
};
