// Saved caption and text styles (Brand Guide types, minus media assets). A caption style
// is the Captions builder's CaptionBasicStyle; a text style is a list of the Text tab's preset
// lines. Only the name / whenToUse / default envelope is brand-guide specific.
import type { CaptionBasicStyle } from "@/components/nle-editor/editor/items/captions/caption-basic-style";
import type { TextLinePreset, TextPresetRole } from "@/components/nle-editor/editor/items/text/text-preset-manifest";

export interface BrandTextStyleFields {
  lines: TextLinePreset[];
}

// The saved lines, tolerating a single flat line without `lines` and lines that kept text in `text`.
export function brandTextStyleLines(style: BrandTextStyleFields): TextLinePreset[] {
  const raw = style as unknown as { lines?: unknown };
  const arr: unknown[] = Array.isArray(raw.lines) ? raw.lines : [style];
  return arr.map((entry) => {
    const line = entry as Partial<TextLinePreset> & { text?: string };
    return { ...line, placeholder: line.placeholder ?? line.text ?? "" } as TextLinePreset;
  });
}

export interface BrandStyleMeta {
  id: string;
  name: string;
  /** When to reach for this style. */
  whenToUse: string;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

// Default first, then newest first. createdAt is ISO, so a string compare is chronological.
export function sortBrandStyles<T extends BrandStyleMeta>(styles: T[]): T[] {
  return [...styles].sort((a, b) => {
    if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
    return b.createdAt.localeCompare(a.createdAt);
  });
}

export interface BrandCaptionStyle extends BrandStyleMeta {
  style: CaptionBasicStyle;
}

export interface BrandTextStyle extends BrandStyleMeta {
  role?: TextPresetRole;
  style: BrandTextStyleFields;
}

export interface BrandGuide {
  captionStyles: BrandCaptionStyle[];
  textStyles: BrandTextStyle[];
}

export interface UpsertBrandCaptionStyleInput {
  id?: string;
  name: string;
  whenToUse?: string;
  isDefault?: boolean;
  style: CaptionBasicStyle;
}

export interface UpsertBrandTextStyleInput {
  id?: string;
  name: string;
  whenToUse?: string;
  isDefault?: boolean;
  role?: TextPresetRole;
  style: BrandTextStyleFields;
}
