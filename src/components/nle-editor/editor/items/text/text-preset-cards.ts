// Text-preset browse-cards, shared by the Brand Guide's Presets tab and the
// text style builder. Mirrors caption-preset-cards.ts: the manifest stays the
// single source of truth for which presets exist, and both surfaces derive
// their cards through the same helpers so a new preset can't appear in one
// place and not the other.
import type { TextPresetPreviewLine } from "@/components/nle-editor/editor/text-preset-preview-context";

import {
  TEXT_PRESETS,
  type TextLinePreset,
  type TextPreset,
  type TextPresetCategory,
} from "./text-preset-manifest";

// A sensible starting point for a brand-new style (falls back to the first
// preset if the manifest ever changes).
export const DEFAULT_TEXT_PRESET_ID = "title-subtitle";

/** The preset's lines, deep-ish copied so edits never mutate the manifest. */
export function seedLines(presetId: string): TextLinePreset[] {
  const preset = TEXT_PRESETS.find((p) => p.id === presetId) ?? TEXT_PRESETS[0];
  return preset.lines.map((l) => ({ ...l, fontStyle: { ...l.fontStyle } }));
}

// Shift a group of lines so their vertical midpoint sits at 0.5 — centers the
// group in the preview card while preserving each element's relative offset.
export function centerLinesVertically<T extends { offsetY: number }>(
  lines: T[],
): T[] {
  if (lines.length === 0) return lines;
  const ys = lines.map((l) => l.offsetY);
  const shift = 0.5 - (Math.min(...ys) + Math.max(...ys)) / 2;
  return lines.map((l) => ({ ...l, offsetY: l.offsetY + shift }));
}

/**
 * Editable lines → the preview overlay's shape.
 *
 * `center` is for the small browse cards ONLY: they letterbox the 9:16
 * composition into a 16:9 crop, so a style positioned near the top or bottom
 * would fall outside the visible band. Anything rendering the FULL frame must
 * leave it off — centring there silently relocates the style and makes a
 * title card authored at Y 12% look like it sits mid-screen.
 */
export function toPreviewLines(
  lines: TextLinePreset[],
  opts?: { center?: boolean },
): TextPresetPreviewLine[] {
  const mapped = lines.map(
    (l): TextPresetPreviewLine => ({
      ...l,
      text: l.placeholder || "Your text",
    }),
  );
  return opts?.center ? centerLinesVertically(mapped) : mapped;
}

// Browse order: group by category so the grid reads consistently.
export const TEXT_VIBE_ORDER: Record<string, number> = {
  clean: 0,
  bold: 1,
  editorial: 2,
  fun: 3,
  soft: 4,
  trendy: 5,
  utility: 6,
};

export const TEXT_CATEGORY_FILTERS: {
  id: "all" | TextPresetCategory;
  label: string;
}[] = [
  { id: "all", label: "All" },
  { id: "clean", label: "Clean" },
  { id: "bold", label: "Bold" },
  { id: "editorial", label: "Editorial" },
  { id: "fun", label: "Fun" },
  { id: "soft", label: "Soft" },
  { id: "trendy", label: "Trendy" },
  { id: "utility", label: "Utility" },
];

export type TextPresetCard = {
  preset: TextPreset;
  category: TextPresetCategory;
  previewLines: TextPresetPreviewLine[];
};

export const TEXT_PRESET_CARDS: TextPresetCard[] = TEXT_PRESETS.map((p) => ({
  preset: p,
  category: p.category,
  // Browse cards crop to 16:9 — centre so top/bottom styles stay visible.
  previewLines: toPreviewLines(seedLines(p.id), { center: true }),
})).sort(
  (a, b) =>
    (TEXT_VIBE_ORDER[a.category] ?? 99) - (TEXT_VIBE_ORDER[b.category] ?? 99),
);
