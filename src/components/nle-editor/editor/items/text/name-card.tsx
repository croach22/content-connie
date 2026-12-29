import React from "react";
import { random, useCurrentFrame } from "remotion";
import { turnFontStyleIntoCss } from "../../inspector/controls/font-style-controls/font-style-controls";
import { resolveTextBackground } from "../../utils/text/text-style";
import type { TextCard, TextItem } from "./text-item-type";

// A name card: a coloured bar, the item's first line as the name and its second as the role. With `scramble`
// the letters cycle and lock left to right as it lands. Packs set it through the graphics pass (cues "namecard").

const UP = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const LO = "abcdefghijklmnopqrstuvwxyz";

export const NameCard: React.FC<{ item: TextItem & { card: TextCard }; opacity: number }> = ({ item, opacity }) => {
  const f = useCurrentFrame();
  const { card } = item;
  const [title = "", sub = ""] = item.text.split("\n");
  const q = Math.max(0, f - 2);
  const scr = (s: string, lock: number, seed: string) =>
    card.scramble
      ? [...s]
          .map((c, i) =>
            c === " " || c === "," || i < lock ? c : (c === c.toUpperCase() ? UP : LO)[Math.floor(random(`${seed}${i}${f}`) * 26)],
          )
          .join("")
      : s;
  return (
    <div
      style={{
        position: "absolute",
        left: item.left,
        top: item.top,
        display: "flex",
        alignItems: "stretch",
        background: resolveTextBackground({ color: item.backgroundColor, opacity: item.backgroundOpacity }),
        borderRadius: 6,
        overflow: "hidden",
        opacity: (card.scramble && f < 1 ? 0.5 : 1) * opacity,
      }}
    >
      <div style={{ width: card.barPx ?? 12, background: card.bar }} />
      <div
        style={{
          padding: "22px 30px 22px 26px",
          fontFamily: item.fontFamily,
          ...turnFontStyleIntoCss(item.fontStyle),
          color: item.color,
          whiteSpace: "pre",
        }}
      >
        <div style={{ fontSize: item.fontSize, letterSpacing: "0.05em", lineHeight: 1.2 }}>{scr(title, Math.floor(q * 1.6), "t")}</div>
        <div style={{ fontSize: card.subPx, letterSpacing: "0.06em", marginTop: 10, color: card.subColor, lineHeight: 1.2 }}>
          {scr(sub, Math.floor(q * 3.2), "s")}
        </div>
      </div>
    </div>
  );
};
