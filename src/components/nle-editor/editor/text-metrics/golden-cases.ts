import type { TextRun } from "./measure-runs";

// Inputs for the measure-runs golden fixtures. sync-font-metrics.ts computes
// their outputs into __fixtures__/measure-runs-golden.json, which the tests
// assert against.

export type GoldenCase = {
  name: string;
  runs: TextRun[];
  maxWidthPx: number;
  lineHeight: number;
};

const body = {
  family: "Inter",
  weight: 600,
  sizePx: 46,
  letterSpacingPx: -0.92,
};
const hero = {
  family: "Playfair Display",
  weight: 900,
  style: "italic" as const,
};

export const GOLDEN_CASES: GoldenCase[] = [
  {
    name: "body one line",
    runs: [{ ...body, text: "the take rate is insane" }],
    maxWidthPx: 860,
    lineHeight: 1.08,
  },
  {
    name: "body wraps",
    runs: [
      {
        ...body,
        text: "and nobody is talking about the real reason it worked",
      },
    ],
    maxWidthPx: 600,
    lineHeight: 1.08,
  },
  {
    name: "lockup lead hero tail",
    runs: [
      { ...body, text: "this is " },
      { ...hero, sizePx: 180, text: "Milk Road" },
      { ...body, text: " for real" },
    ],
    maxWidthPx: 972,
    lineHeight: 1.0,
  },
  {
    name: "glued runs",
    runs: [
      { ...body, text: "half" },
      { ...hero, sizePx: 90, text: "way" },
    ],
    maxWidthPx: 400,
    lineHeight: 1.1,
  },
  {
    name: "tiktok sans caps",
    runs: [
      {
        family: "TikTok Sans",
        weight: 700,
        sizePx: 72,
        text: "THE ALMOST THE RISE",
      },
    ],
    maxWidthPx: 860,
    lineHeight: 1.15,
  },
  {
    name: "punctuation",
    runs: [
      {
        family: "Oswald",
        weight: 600,
        sizePx: 64,
        text: "“Wait—really?” it’s 100%…",
      },
    ],
    maxWidthPx: 860,
    lineHeight: 1.2,
  },
  {
    name: "nearest weight",
    runs: [
      { family: "Inter", weight: 650, sizePx: 50, text: "nearest weight" },
    ],
    maxWidthPx: 860,
    lineHeight: 1.2,
  },
  {
    name: "unknown font estimates",
    runs: [
      {
        family: "Not A Font",
        weight: 400,
        sizePx: 40,
        text: "estimated width",
      },
    ],
    maxWidthPx: 860,
    lineHeight: 1.2,
  },
  {
    name: "long word overflows",
    runs: [{ ...body, text: "supercalifragilisticexpialidocious ok" }],
    maxWidthPx: 300,
    lineHeight: 1.08,
  },
];
