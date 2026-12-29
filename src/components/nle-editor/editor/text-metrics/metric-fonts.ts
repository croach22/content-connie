import { CAPTION_PRESETS } from "../items/captions/caption-preset-manifest";
import { TEXT_PRESETS } from "../items/text/text-preset-manifest";

// The (family, weight, style) set gen-font-metrics bakes into font-metrics.json:
// every caption/text preset's font plus the fonts coded elements declare. A
// font missing here measures with the 0.55·size estimate, so a new preset or
// element font must be regenerated (the coverage test fails until it is).

export type FontStyle = "normal" | "italic";
export type FontKey = { family: string; weight: number; style: FontStyle };

// Fonts declared by coded elements (items/elements). Kept here until the
// element registry exports its own list.
export const ELEMENT_FONTS: FontKey[] = [
  { family: "Inter", weight: 600, style: "normal" },
  { family: "Playfair Display", weight: 900, style: "italic" },
];

// Measured characters: printable ASCII, Latin-1, and the punctuation the page
// splitter emits. Index-aligned with each font's `advances` array.
export const METRIC_CHARSET: string = (() => {
  let s = "";
  for (let c = 0x20; c <= 0x7e; c++) s += String.fromCodePoint(c);
  for (let c = 0xa0; c <= 0xff; c++) s += String.fromCodePoint(c);
  return s + "‘’“”–—…•";
})();

export const fontKeyId = (k: FontKey): string =>
  `${k.family}|${k.weight}|${k.style}`;

export function metricFonts(): FontKey[] {
  const keys = new Map<string, FontKey>();
  const add = (k: FontKey) => keys.set(fontKeyId(k), k);
  for (const p of CAPTION_PRESETS) {
    add({ family: p.fontFamily, weight: p.weight, style: "normal" });
  }
  for (const p of TEXT_PRESETS) {
    for (const l of p.lines) {
      add({
        family: l.fontFamily,
        weight: Number(l.fontStyle.weight) || 400,
        style: l.fontStyle.variant === "italic" ? "italic" : "normal",
      });
    }
  }
  ELEMENT_FONTS.forEach(add);
  return [...keys.values()].sort((a, b) =>
    fontKeyId(a).localeCompare(fontKeyId(b)),
  );
}
