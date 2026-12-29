import React from "react";
import { Grade } from "./video-item-type";

// Turns a clip's Grade into its CSS filter. S-Log3 clips first get a technical conversion to Rec.709 (decode,
// exposure in linear light, filmic tone map, gamut matrix); then blacks/midtones/temperature/tint, then plain CSS
// contrast/saturation/gain. The SVG filter is rendered by VideoLayer, so preview and render use the same math.

const needsSvg = (g: Grade) =>
  g.input === "slog3" ||
  (g.blacks ?? 0) !== 0 ||
  (g.midtones ?? 1) !== 1 ||
  (g.temperature ?? 0) !== 0 ||
  (g.tint ?? 0) !== 0;

// On S-Log3 clips temperature/tint are white balance inside the log stage, not part of this display curve.
const needsCurve = (g: Grade) =>
  (g.blacks ?? 0) !== 0 ||
  (g.midtones ?? 1) !== 1 ||
  (g.input !== "slog3" && ((g.temperature ?? 0) !== 0 || (g.tint ?? 0) !== 0));

export const gradeFilterId = (itemId: string) =>
  `grade-${itemId.replace(/[^a-zA-Z0-9_-]/g, "_")}`;

export const gradeFilterCss = (g: Grade, itemId: string) => {
  const css = `contrast(${g.contrast ?? 1}) saturate(${g.saturation ?? 1}) brightness(${g.brightness ?? 1})`;
  return needsSvg(g) ? `url(#${gradeFilterId(itemId)}) ${css}` : css;
};

// Sony S-Log3 code value (0..1 of full range) to scene-linear, 0.18 = mid grey.
const slog3ToLinear = (x: number) => {
  const cv = x * 1023;
  return cv >= 171.2102946929
    ? Math.pow(10, (cv - 420) / 261.5) * 0.19 - 0.01
    : ((cv - 95) * 0.01125) / (171.2102946929 - 95);
};
// Narkowicz ACES fit: filmic toe and highlight roll-off, display-linear out.
const acesFit = (x: number) =>
  Math.min(
    1,
    Math.max(0, (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14)),
  );

// White balance as log2 channel gains in linear light, luminance-neutral; temp -1 cools by 2 stops of R vs B per side.
const wbGains = (temp: number, tint: number) => {
  const lr = 2 * temp + 0.5 * tint;
  const lg = -tint;
  const lb = -2 * temp + 0.5 * tint;
  const norm = 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
  return { r: 2 ** (lr - norm), g: 2 ** (lg - norm), b: 2 ** (lb - norm) };
};

const SAMPLES = 256;
const slog3Table = (stops: number, channelGain: number) =>
  Array.from({ length: SAMPLES }, (_, i) => {
    const lin =
      Math.max(0, slog3ToLinear(i / (SAMPLES - 1))) *
      0.8 *
      Math.pow(2, stops) *
      channelGain;
    return Math.pow(acesFit(lin), 1 / 2.2).toFixed(4);
  }).join(" ");

// S-Gamut3 -> Rec.709 (D65), from the published primaries; rows sum to 1 so greys stay grey.
const SGAMUT3_TO_709 =
  "1.8779 -0.7942 -0.0837 0 0  -0.1768 1.3510 -0.1742 0 0  -0.0262 -0.1484 1.1746 0 0  0 0 0 1 0";

export const GradeSvgFilter: React.FC<{ grade: Grade; itemId: string }> = ({
  grade,
  itemId,
}) => {
  if (!needsSvg(grade)) return null;
  const blacks = grade.blacks ?? 0;
  const exponent = 1 / (grade.midtones ?? 1);
  const t = grade.temperature ?? 0;
  const tint = grade.tint ?? 0;
  const isLog = grade.input === "slog3";
  const gain = isLog
    ? { r: 1, g: 1, b: 1 }
    : {
        r: 1 + 0.12 * t + 0.05 * tint,
        g: 1 - 0.08 * tint,
        b: 1 - 0.12 * t + 0.05 * tint,
      };
  // out = amplitude * in^exponent + offset; blacks lifts/crushes the floor while keeping white at 1.
  const fn = (c: "r" | "g" | "b") => ({
    type: "gamma" as const,
    amplitude: (1 - blacks) * gain[c],
    exponent,
    offset: blacks,
  });
  const wb = wbGains(t, tint);
  const stops = grade.exposure ?? 0;
  return (
    <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden>
      <filter id={gradeFilterId(itemId)} colorInterpolationFilters="sRGB">
        {isLog && (
          <>
            <feComponentTransfer>
              <feFuncR type="table" tableValues={slog3Table(stops, wb.r)} />
              <feFuncG type="table" tableValues={slog3Table(stops, wb.g)} />
              <feFuncB type="table" tableValues={slog3Table(stops, wb.b)} />
            </feComponentTransfer>
            <feColorMatrix type="matrix" values={SGAMUT3_TO_709} />
          </>
        )}
        {needsCurve(grade) && (
          <feComponentTransfer>
            <feFuncR {...fn("r")} />
            <feFuncG {...fn("g")} />
            <feFuncB {...fn("b")} />
          </feComponentTransfer>
        )}
      </filter>
    </svg>
  );
};
