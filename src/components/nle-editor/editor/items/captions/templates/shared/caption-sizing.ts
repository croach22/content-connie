import type { LayoutLine } from "../shared/caption-types";

// ═══════════════════════════════════════════════════════════════════
// Shared Caption Sizing Module
//
// Two distinct sizing philosophies:
//   1. EMPHASIS (container-driven): container is input, font sizes are output
//   2. BODY & WORD (text-driven): font size is input, container hugs the text
//
// Templates own: fonts, colors, layout algorithm, alignment, animation.
// This module owns: safe zones, font clamping, padding ratios, overflow.
// ═══════════════════════════════════════════════════════════════════

// --- Dynamic minimum font size (scales with composition) ---

export function getMinFontSize(compositionWidth: number): number {
  return Math.max(14, Math.round(compositionWidth * 0.04));
}

// ═══════════════════════════════════════════════════════════════════
// 1. EMPHASIS — Container-Driven
// ═══════════════════════════════════════════════════════════════════

/** Override ranges — templates can customize but not blow past these */
const SAFE_ZONE_LIMITS = {
  width: { min: 0.5, max: 0.9 },
  height: { min: 0.4, max: 0.9 },
};

const SAFE_ZONE_DEFAULTS = {
  width: 0.8,
  height: 0.8,
};

export interface SafeZoneOverrides {
  width?: number;
  height?: number;
}

export interface SafeZone {
  width: number;
  height: number;
  offsetX: number;
  offsetY: number;
}

/**
 * Compute the emphasis safe zone — the box that text fills.
 * Aspect-ratio aware: uses defaults, clamped to enforced ranges.
 */
export function getSafeZone(
  compositionWidth: number,
  compositionHeight: number,
  overrides?: SafeZoneOverrides,
): SafeZone {
  const widthPct = clamp(
    overrides?.width ?? SAFE_ZONE_DEFAULTS.width,
    SAFE_ZONE_LIMITS.width.min,
    SAFE_ZONE_LIMITS.width.max,
  );
  const heightPct = clamp(
    overrides?.height ?? SAFE_ZONE_DEFAULTS.height,
    SAFE_ZONE_LIMITS.height.min,
    SAFE_ZONE_LIMITS.height.max,
  );

  const width = Math.round(compositionWidth * widthPct);
  const height = Math.round(compositionHeight * heightPct);
  const offsetX = Math.round((compositionWidth - width) / 2);
  const offsetY = Math.round((compositionHeight - height) / 2);

  return { width, height, offsetX, offsetY };
}

/**
 * Shrink emphasis lines to fit a container height.
 *
 * Strategy: iteratively shrink the LARGEST lines first.
 * This preserves visual hierarchy — small lines stay readable
 * while oversized lines give up space.
 */
export function shrinkToFit(
  lines: LayoutLine[],
  containerHeight: number,
  options?: {
    /** Multiplier for line height when computing total (default: use each line's own) */
    lineHeightOverride?: number;
    /** Max iterations to prevent infinite loops */
    maxIterations?: number;
    /** How much to shrink per step (default: 0.95 = 5% reduction) */
    shrinkFactor?: number;
  },
): LayoutLine[] {
  const maxIter = options?.maxIterations ?? 50;
  const shrinkFactor = options?.shrinkFactor ?? 0.95;
  const result = lines.map((line) => ({ ...line }));

  for (let iter = 0; iter < maxIter; iter++) {
    const totalHeight = computeTotalHeight(result, options?.lineHeightOverride);
    if (totalHeight <= containerHeight) break;

    // Find the line with the largest font size
    let maxIdx = 0;
    let maxSize = 0;
    for (let i = 0; i < result.length; i++) {
      if (result[i].fontSize > maxSize) {
        maxSize = result[i].fontSize;
        maxIdx = i;
      }
    }

    // Shrink it
    result[maxIdx] = {
      ...result[maxIdx],
      fontSize: Math.round(result[maxIdx].fontSize * shrinkFactor),
    };
  }

  return result;
}

/** Compute total height of emphasis lines in pixels */
export function computeTotalHeight(
  lines: LayoutLine[],
  lineHeightOverride?: number,
): number {
  return lines.reduce((sum, line) => {
    const lh = lineHeightOverride ?? line.lineHeight;
    return sum + line.fontSize * lh;
  }, 0);
}

/**
 * Get the appropriate line height multiplier for emphasis.
 *
 * 0.75x is tight and works for ALL-CAPS (no descenders).
 * 0.85x is safer for mixed-case to avoid clipping g, y, p, q, j.
 */
export function getEmphasisLineHeight(isAllUppercase: boolean): number {
  return isAllUppercase ? 0.75 : 0.85;
}

// ═══════════════════════════════════════════════════════════════════
// 2. BODY & WORD — Text-Driven
// ═══════════════════════════════════════════════════════════════════

export interface StyleMetrics {
  fontSize: number;
  lineHeight: number;
  paddingH: number;
  paddingV: number;
  maxWrapWidth: number;
  maxHeight: number;
}

export interface StyleOverrides {
  /** Font size ratio relative to compositionWidth (default: 1/12 for body, 1/8 for word) */
  fontSizeRatio?: number;
  /** Line height multiplier (default: 1.3 for body) */
  lineHeight?: number;
  /** Max font size cap in px */
  maxFontSize?: number;
  /** Max wrap width as fraction of compositionWidth (default: 0.8) */
  maxWrapWidthRatio?: number;
  /** Max height as fraction of compositionHeight (default: 0.6) */
  maxHeightRatio?: number;
}

const BODY_DEFAULTS = {
  fontSizeRatio: 1 / 12,
  lineHeight: 1.3,
  maxFontSize: 72,
  maxWrapWidthRatio: 0.8,
  maxHeightRatio: 0.6,
};

const WORD_DEFAULTS = {
  fontSizeRatio: 1 / 8,
  lineHeight: 1.0,
  maxFontSize: 120,
  maxWrapWidthRatio: 0.8,
  maxHeightRatio: 0.6,
};

/**
 * Get style metrics for body or word-by-word mode.
 *
 * Font size is the input (derived from composition width).
 * The "container" hugs the text — padding is proportional to font size.
 */
export function getStyleMetrics(
  compositionWidth: number,
  compositionHeight: number,
  mode: "body" | "word",
  overrides?: StyleOverrides,
): StyleMetrics {
  const defaults = mode === "body" ? BODY_DEFAULTS : WORD_DEFAULTS;
  const minFont = getMinFontSize(compositionWidth);

  const ratio = overrides?.fontSizeRatio ?? defaults.fontSizeRatio;
  const maxFont = overrides?.maxFontSize ?? defaults.maxFontSize;
  const fontSize = clamp(
    Math.round(compositionWidth * ratio),
    minFont,
    maxFont,
  );

  const lineHeight = overrides?.lineHeight ?? defaults.lineHeight;

  // Padding proportional to font size
  const paddingH = Math.round(fontSize * 0.3);
  const paddingV = Math.round(fontSize * 0.2);

  const maxWrapWidthRatio =
    overrides?.maxWrapWidthRatio ?? defaults.maxWrapWidthRatio;
  const maxWrapWidth = Math.round(compositionWidth * maxWrapWidthRatio);

  const maxHeightRatio = overrides?.maxHeightRatio ?? defaults.maxHeightRatio;
  const maxHeight = Math.round(compositionHeight * maxHeightRatio);

  return { fontSize, lineHeight, paddingH, paddingV, maxWrapWidth, maxHeight };
}

// --- Utilities ---

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
