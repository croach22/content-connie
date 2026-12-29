// Framework-free extraction of the caption composer's style dialect and the ONE
// place it is translated to the canonical CaptionBasicStyle. Lifted verbatim out
// of captions-panel.tsx so both the panel (UI) and the templates codegen
// (scripts/gen-templates.ts) resolve presets through the exact same logic — no
// second copy to drift. See the composerToStyle comment for the chokepoint rule.
import type { BodyMode } from "./templates/shared/caption-types";
import type { AnimationType } from "./templates/shared/caption-animations";
import type { CaptionBasicStyle } from "./caption-basic-style";
import {
  DEFAULT_LINES_PER_PAGE,
  DEFAULT_MAX_CHARS_PER_LINE,
} from "./create-context-aware-captions";
import {
  presetStripsPunctuation,
  type CaptionPreset,
} from "./caption-preset-manifest";

// The composer's format IS the bodyMode.
export type FormatValue = BodyMode;

// Letter casing forced on the caption. Maps 1:1 to CSS text-transform and the
// item's textTransform field. "none" = as typed (keeps the transcript's own
// capitals), "uppercase"/"lowercase" force the case, "capitalize" = Title Case
// (first letter of each word). "capitalize" is retained for presets that still
// declare it but is no longer offered in the Case toggle.
export type TextCase = "none" | "uppercase" | "capitalize" | "lowercase";

export type ComposerState = {
  format: FormatValue;
  scale: number;
  positionX: number;
  positionY: number;
  fontFamily: string;
  fontWeight: string; // "400".."900"; maps to item fontStyle.weight
  baseColor: string;
  emphasisColor: string;
  highlightModality: "none" | "fill" | "background";
  lineSpacing: number;
  letterSpacing: number;
  // Custom builder — stroke + shadow (existing CaptionsItem fields).
  strokeWidth: number; // 0 = off
  strokeColor: string;
  // Granular drop shadow. shadowOpacity 0 = off. Maps 1:1 to the item's
  // shadowColor/shadowOpacity/shadowBlur/shadowOffsetX/shadowOffsetY.
  shadowColor: string;
  shadowBlur: number;
  shadowOffsetX: number;
  shadowOffsetY: number;
  shadowOpacity: number; // 0–100 (%)
  // Container background: a filled box behind the whole caption text block.
  containerBgEnabled: boolean;
  containerBgColor: string;
  containerBgOpacity: number; // 0–100 (%)
  containerBgRadius: number;
  containerBgPadding: number;
  animationType: AnimationType;
  textCase: TextCase;
  // Strip trailing periods/commas from displayed words (the clean short-form
  // look). Break logic still reads the raw punctuation; only display changes.
  stripPunctuation: boolean;
  // Max characters per line, 8–40.
  maxCharsPerLine: number;
  // Lines per page, 1–4 (Single Line and Word by Word ignore it).
  linesPerPage: number;
  // Advanced — per-target (emphasis word) overrides + highlight-box geometry.
  // These map to optional CaptionsItem fields; unset = inherit the base look.
  emphasisStrokeEnabled: boolean;
  emphasisStrokeWidth: number;
  emphasisStrokeColor: string;
  emphasisShadowMode: "inherit" | "none" | "soft" | "hard";
  highlightCornerRadius: number;
  highlightPadding: number;
};

// bodyMode we persist/preview (format IS the bodyMode).
function effectiveBodyMode(s: ComposerState): BodyMode {
  return s.format;
}

// Granular shadow → the shape the renderer/preview expect. Opacity 0 = off, so
// pass undefined for the offsets/blur to keep the caption clean.
function resolveShadowFields(s: ComposerState): {
  shadowColor?: string;
  shadowOpacity?: number;
  shadowBlur?: number;
  shadowOffsetX?: number;
  shadowOffsetY?: number;
} {
  return {
    shadowColor: s.shadowColor,
    shadowOpacity: s.shadowOpacity / 100,
    shadowBlur: s.shadowBlur,
    shadowOffsetX: s.shadowOffsetX,
    shadowOffsetY: s.shadowOffsetY,
  };
}

// THE bridge: the composer's UI-ergonomic shape → the canonical, render/item-
// aligned CaptionBasicStyle. This is the ONE place the "dialect" is translated —
// renames (baseColor→color, emphasisColor→highlightColor, lineSpacing→lineHeight,
// containerBg*→containerBackground*), the 0–100→0–1 opacity conversion, the
// 3-state highlightModality → boolean+colors collapse, and the composer-Y
// ("% from top") → renderer-Y (100 = top) inversion. Preview and generation both
// derive from this object, so they cannot drift. Inverse: styleToComposer.
//
// ARCHITECTURE — keep the two customizers living together. This function (and its
// inverse brandStyleToComposer) is the SINGLE schema chokepoint: no UI should ever
// read/write CaptionBasicStyle fields directly — always translate through here, so a
// caption-schema change flows to every consumer at once. When the Brand Guide
// "design playground" is built, it MUST reuse an extracted <CaptionStyleBuilder>
// lifted from this file's Builder controls — never a reimplementation. Extraction is
// step 1 of that work.
export function composerToStyle(s: ComposerState): CaptionBasicStyle {
  const boxed = s.highlightModality === "background";
  const bgOn = s.containerBgEnabled;
  const bodyMode = effectiveBodyMode(s);
  return {
    bodyMode,
    animationType: s.animationType,
    positionX: s.positionX,
    positionY: 100 - s.positionY,
    scale: s.scale,
    textCase: s.textCase,
    // Word-by-word captions never carry punctuation — force it off regardless of
    // the toggle (a single word with a trailing comma/period reads wrong).
    stripPunctuation: bodyMode === "word" ? true : s.stripPunctuation,
    maxCharsPerLine: s.maxCharsPerLine,
    linesPerPage: s.linesPerPage,
    fontFamily: s.fontFamily,
    fontWeight: s.fontWeight,
    color: s.baseColor,
    // "fill" tints the active word; "none"/"background" keep it at the base
    // color (the background box is drawn separately).
    highlightColor:
      s.highlightModality === "fill" ? s.emphasisColor : s.baseColor,
    highlightBackgroundEnabled: boxed,
    highlightBackgroundColor: s.emphasisColor,
    letterSpacing: s.letterSpacing,
    lineHeight: s.lineSpacing,
    strokeWidth: s.strokeWidth,
    strokeColor: s.strokeColor,
    // Emphasis-word overrides — omit (undefined) = inherit the base look.
    emphasisStrokeWidth: s.emphasisStrokeEnabled
      ? s.emphasisStrokeWidth
      : undefined,
    emphasisStrokeColor: s.emphasisStrokeEnabled
      ? s.emphasisStrokeColor
      : undefined,
    emphasisShadowMode:
      s.emphasisShadowMode === "inherit" ? undefined : s.emphasisShadowMode,
    // Highlight-box geometry only applies to the boxed ("background") mode.
    highlightCornerRadius: boxed ? s.highlightCornerRadius : undefined,
    highlightPadding: boxed ? s.highlightPadding : undefined,
    ...resolveShadowFields(s),
    // Container background — omit (undefined) when off so captions stay clean.
    containerBackgroundColor: bgOn ? s.containerBgColor : undefined,
    containerBackgroundOpacity: bgOn ? s.containerBgOpacity / 100 : undefined,
    backgroundCornerRadius: bgOn ? s.containerBgRadius : undefined,
    backgroundPadding: bgOn ? s.containerBgPadding : undefined,
  };
}

export const DEFAULT_STATE: ComposerState = {
  format: "single-line",
  scale: 100,
  positionX: 50,
  positionY: 80, // lower-third by default (near the bottom edge, with margin)
  fontFamily: "Montserrat",
  fontWeight: "600",
  baseColor: "#ffffff",
  emphasisColor: "#FFE24D", // matches the Classic color preset
  highlightModality: "fill",
  lineSpacing: 1.1,
  letterSpacing: -5,
  strokeWidth: 0,
  strokeColor: "#000000",
  shadowColor: "#000000",
  shadowBlur: 12,
  shadowOffsetX: 2,
  shadowOffsetY: 2,
  shadowOpacity: 60, // matches the old "soft" preset
  containerBgEnabled: false,
  containerBgColor: "#000000",
  containerBgOpacity: 80,
  containerBgRadius: 20,
  containerBgPadding: 20,
  animationType: "fade",
  textCase: "none",
  stripPunctuation: true, // clean short-form look by default
  maxCharsPerLine: DEFAULT_MAX_CHARS_PER_LINE,
  linesPerPage: DEFAULT_LINES_PER_PAGE,
  emphasisStrokeEnabled: false,
  emphasisStrokeWidth: 8,
  emphasisStrokeColor: "#000000",
  emphasisShadowMode: "inherit",
  highlightCornerRadius: 8,
  highlightPadding: 6,
};

export function sameColor(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

// Inverse of composerToStyle for a saved Brand Guide caption style — a raw
// CaptionBasicStyle (not a live item, so no absolute-geometry inversion like the
// panel's styleToComposer). Loads a saved look into the composer so it can be
// applied / tweaked in the Builder. Returns only the fields the style carries;
// the caller spreads it over the current composer state.
export function brandStyleToComposer(
  style: CaptionBasicStyle,
): Partial<ComposerState> {
  const boxed = style.highlightBackgroundEnabled === true;
  const noneHighlight =
    !boxed &&
    style.highlightColor != null &&
    style.color != null &&
    sameColor(style.highlightColor, style.color);
  const hasBg = (style.containerBackgroundOpacity ?? 0) > 0;

  const out: Partial<ComposerState> = {
    highlightModality: boxed ? "background" : noneHighlight ? "none" : "fill",
    containerBgEnabled: hasBg,
  };
  if (style.bodyMode != null) out.format = style.bodyMode;
  if (style.animationType != null) out.animationType = style.animationType;
  if (style.positionX != null) out.positionX = style.positionX;
  if (style.positionY != null) out.positionY = 100 - style.positionY;
  if (style.scale != null) out.scale = style.scale;
  if (style.textCase != null) out.textCase = style.textCase;
  if (style.stripPunctuation != null)
    out.stripPunctuation = style.stripPunctuation;
  out.maxCharsPerLine = style.maxCharsPerLine ?? DEFAULT_MAX_CHARS_PER_LINE;
  out.linesPerPage = style.linesPerPage ?? DEFAULT_LINES_PER_PAGE;
  if (style.fontFamily != null) out.fontFamily = style.fontFamily;
  if (style.fontWeight != null) out.fontWeight = style.fontWeight;
  if (style.color != null) out.baseColor = style.color;
  const emph = boxed
    ? style.highlightBackgroundColor
    : noneHighlight
      ? undefined
      : style.highlightColor;
  if (emph != null) out.emphasisColor = emph;
  if (style.letterSpacing != null) out.letterSpacing = style.letterSpacing;
  if (style.lineHeight != null) out.lineSpacing = style.lineHeight;
  if (style.strokeWidth != null) out.strokeWidth = style.strokeWidth;
  if (style.strokeColor != null) out.strokeColor = style.strokeColor;
  if (style.emphasisStrokeWidth != null) {
    out.emphasisStrokeEnabled = true;
    out.emphasisStrokeWidth = style.emphasisStrokeWidth;
  }
  if (style.emphasisStrokeColor != null)
    out.emphasisStrokeColor = style.emphasisStrokeColor;
  out.emphasisShadowMode = style.emphasisShadowMode ?? "inherit";
  if (style.highlightCornerRadius != null)
    out.highlightCornerRadius = style.highlightCornerRadius;
  if (style.highlightPadding != null)
    out.highlightPadding = style.highlightPadding;
  if (style.shadowColor != null) out.shadowColor = style.shadowColor;
  if (style.shadowBlur != null) out.shadowBlur = style.shadowBlur;
  if (style.shadowOffsetX != null) out.shadowOffsetX = style.shadowOffsetX;
  if (style.shadowOffsetY != null) out.shadowOffsetY = style.shadowOffsetY;
  if (style.shadowOpacity != null)
    out.shadowOpacity = Math.round(style.shadowOpacity * 100);
  if (hasBg) {
    if (style.containerBackgroundColor != null)
      out.containerBgColor = style.containerBackgroundColor;
    out.containerBgOpacity = Math.round(
      (style.containerBackgroundOpacity ?? 0) * 100,
    );
    if (style.backgroundCornerRadius != null)
      out.containerBgRadius = style.backgroundCornerRadius;
    if (style.backgroundPadding != null)
      out.containerBgPadding = style.backgroundPadding;
  }
  return out;
}

// A preset → the composer fields it sets. weight → string; scale (1.0-based) →
// composer %.
export function presetToState(p: CaptionPreset): Partial<ComposerState> {
  return {
    stripPunctuation: presetStripsPunctuation(p),
    format: p.format,
    fontFamily: p.fontFamily,
    fontWeight: String(p.weight),
    baseColor: p.baseColor,
    emphasisColor: p.emphasisColor,
    highlightModality: p.highlightModality,
    lineSpacing: p.lineSpacing,
    letterSpacing: p.letterSpacing,
    strokeWidth: p.strokeWidth,
    strokeColor: p.strokeColor,
    shadowOpacity: p.shadowOpacity,
    shadowColor: p.shadowColor,
    shadowBlur: p.shadowBlur,
    shadowOffsetX: p.shadowOffsetX,
    shadowOffsetY: p.shadowOffsetY,
    containerBgEnabled: p.containerBgEnabled,
    containerBgColor: p.containerBgColor,
    containerBgOpacity: p.containerBgOpacity,
    containerBgRadius: p.containerBgRadius,
    containerBgPadding: p.containerBgPadding,
    textCase: p.textCase,
    animationType: p.animationType,
    ...(p.scale != null ? { scale: Math.round(p.scale * 100) } : {}),
    // Active-word highlight box geometry (background modality). Omit → composer
    // defaults from DEFAULT_STATE.
    ...(p.highlightCornerRadius != null
      ? { highlightCornerRadius: p.highlightCornerRadius }
      : {}),
    ...(p.highlightPadding != null
      ? { highlightPadding: p.highlightPadding }
      : {}),
  };
}
