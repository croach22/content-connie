import React, { useMemo } from "react";
import { AbsoluteFill } from "remotion";
import type { CaptionTemplate } from "../items/captions/captions-item-type";
import type { CaptionBasicStyle } from "../items/captions/caption-basic-style";
import {
  DEFAULT_LINES_PER_PAGE,
  packLines,
  stripDisplayPunctuation,
} from "../items/captions/create-context-aware-captions";
import type {
  CaptionMode,
  EmphasisToken,
} from "../items/captions/templates/shared/caption-types";
import { BasicBody } from "../items/captions/templates/basic/basic-body";
import type { CaptionAnimation } from "../items/captions/templates/shared/caption-animations";
import { resolveTextShadow } from "../utils/text/text-style";

/** No animation — show all text at once */
const NO_ANIMATION: CaptionAnimation = {
  type: "none",
  duration: 0,
  easing: "linear",
  stagger: 0,
};

import type { AnimationType } from "../items/captions/templates/shared/caption-animations";

/** Build a preview-friendly animation config for a given type.
 *  Opacity-only animations (fade, blur) need a longer duration to be
 *  visible during scrub; movement-based ones are readable at shorter durations. */
function makePreviewAnimation(type: AnimationType = "rise"): CaptionAnimation {
  const isOpacityOnly = type === "fade" || type === "blur-reveal";
  return {
    type,
    duration: isOpacityOnly ? 500 : 150,
    easing: type === "bounce" || type === "stamp" ? "spring" : "ease-out",
    stagger: 60,
  };
}

/** Total animation span in ms — words stagger across this range */
const ANIMATION_DURATION_MS = 3500;

/**
 * Base sample tokens with staggered timing.
 * "Scrub to preview, click to customize" — the sample doubles as the
 * interaction hint, rendered in each preset's own style.
 */
const BASE_TOKENS: EmphasisToken[] = (() => {
  const words: Omit<EmphasisToken, "startMs" | "endMs">[] = [
    { text: "Scrub", tier: "primary", italic: false },
    { text: "to", tier: "neutral", italic: false },
    { text: "preview,", tier: "secondary", italic: true },
    { text: "click", tier: "primary", italic: false },
    { text: "to", tier: "neutral", italic: false },
    { text: "customize", tier: "secondary", italic: true },
  ];
  const step = ANIMATION_DURATION_MS / words.length;
  return words.map((w, i) => ({
    ...w,
    startMs: Math.round(i * step),
    endMs: Math.round((i + 1) * step),
  }));
})();

/**
 * Build tokens for the preview.
 *
 * When scrubbing: keep real startMs/endMs so animations can compute timing.
 * When not scrubbing: show everything (startMs=0, endMs=far-future).
 */
function buildScrubTokens(): EmphasisToken[] {
  // Always keep real timing so body modes can show active/inactive word states.
  // Emphasis modes render all words regardless of timing.
  return BASE_TOKENS;
}

// Style comes from the shared CaptionBasicStyle (spread from the config);
// these are the preview-only concerns layered on top.
export const CaptionPreviewOverlay: React.FC<
  CaptionBasicStyle & {
    template: CaptionTemplate;
    captionMode?: CaptionMode;
    overlayEnabled?: boolean;
    colorPaletteId?: string;
    scrubProgress?: number;
    compositionWidth: number;
    compositionHeight: number;
    showContainerBounds?: boolean;
    customPaletteColors?: string[];
  }
> = ({
  captionMode = "emphasis",
  scrubProgress,
  compositionWidth,
  compositionHeight,
  animationType,
  bodyMode,
  positionX = 50,
  positionY = 50,
  scale = 100,
  textCase = "none",
  stripPunctuation = false,
  maxCharsPerLine,
  linesPerPage,
  showContainerBounds = false,
  fontFamily: basicFontFamily,
  fontWeight: basicFontWeight,
  color: basicColor,
  highlightColor: basicHighlightColor,
  highlightBackgroundEnabled: basicHighlightBgEnabled,
  highlightBackgroundColor: basicHighlightBgColor,
  letterSpacing: basicLetterSpacing,
  lineHeight: basicLineHeight,
  strokeWidth: basicStrokeWidth,
  strokeColor: basicStrokeColor,
  emphasisStrokeWidth: basicEmphasisStrokeWidth,
  emphasisStrokeColor: basicEmphasisStrokeColor,
  emphasisShadowMode: basicEmphasisShadowMode,
  highlightCornerRadius: basicHighlightCornerRadius,
  highlightPadding: basicHighlightPadding,
  containerBackgroundColor: basicContainerBgColor,
  containerBackgroundOpacity: basicContainerBgOpacity,
  backgroundCornerRadius: basicBackgroundCornerRadius,
  backgroundPadding: basicBackgroundPadding,
  shadowMode,
  shadowColor: basicShadowColor,
  shadowOpacity: basicShadowOpacity,
  shadowBlur: basicShadowBlur,
  shadowOffsetX: basicShadowOffsetX,
  shadowOffsetY: basicShadowOffsetY,
}) => {
  // Only the basic (default) template survives — styled templates are gone.
  const isBasicBody = bodyMode != null;
  const isBasicLineMode =
    bodyMode === "line" || bodyMode === "line-word" || bodyMode === "page";
  const containerWidth = Math.round(compositionWidth * 0.8);
  // Match the REAL caption item's height so the preview's Y placement lines up
  // with the applied render. getSizeForMode uses a fixed defaultFontSize(80) *
  // defaultLineHeight(1.2) * defaultMaxLines(2).
  const containerHeight =
    isBasicLineMode || isBasicBody
      ? 80 * 1.2 * 2
      : Math.round(compositionHeight * 0.25);
  const offsetX = Math.round(
    (compositionWidth - containerWidth) * (positionX / 100),
  );
  const offsetY = Math.round(
    (compositionHeight - containerHeight) * (1 - positionY / 100),
  );

  // Granular shadow (Custom builder) wins when an opacity is supplied; otherwise
  // fall back to the None/Soft/Hard preset.
  const textShadow =
    basicShadowOpacity != null
      ? basicShadowOpacity > 0
        ? resolveTextShadow({
            color: basicShadowColor ?? "#000000",
            opacity: basicShadowOpacity,
            blur: basicShadowBlur ?? 0,
            offsetX: basicShadowOffsetX ?? 0,
            offsetY: basicShadowOffsetY ?? 0,
          })
        : undefined
      : shadowMode === "hard"
        ? resolveTextShadow({
            color: "#000000",
            opacity: 0.85,
            blur: 0,
            offsetX: 4,
            offsetY: 4,
          })
        : shadowMode === "soft"
          ? resolveTextShadow({
              color: "#000000",
              opacity: 0.6,
              blur: 12,
              offsetX: 2,
              offsetY: 2,
            })
          : undefined;

  const isScrubbing = scrubProgress != null;
  const isBodyLine =
    captionMode === "body" &&
    (bodyMode === "line" || bodyMode === "line-word" || bodyMode === "page");
  // Body line modes: show all words at rest so both lines are visible in thumbnails.
  // Other modes: show at midpoint so a word is highlighted.
  const restTimeMs = isBodyLine
    ? ANIMATION_DURATION_MS
    : ANIMATION_DURATION_MS * 0.45;
  const scrubTimeMs = isScrubbing
    ? scrubProgress * ANIMATION_DURATION_MS
    : restTimeMs;

  const previewAnim = useMemo(
    () => makePreviewAnimation(animationType),
    [animationType],
  );
  const activeAnimation = isScrubbing ? previewAnim : NO_ANIMATION;

  const tokens = useMemo(() => {
    const raw = buildScrubTokens();
    const base = stripPunctuation
      ? raw.map((t) => ({ ...t, text: stripDisplayPunctuation(t.text) }))
      : raw;
    // With a character setting, page the sample like generation does: lines of
    // ≤ maxCharsPerLine, 1 per page in Single Line and linesPerPage otherwise.
    const pages: EmphasisToken[][] = [];
    if (maxCharsPerLine) {
      const lines = packLines(base, maxCharsPerLine);
      const perPage =
        bodyMode === "single-line"
          ? 1
          : (linesPerPage ?? DEFAULT_LINES_PER_PAGE);
      for (let i = 0; i < lines.length; i += perPage) {
        pages.push(lines.slice(i, i + perPage).flat());
      }
    } else {
      if (bodyMode !== "single-line") return base;
      // Single Line shows one short page (≤3 words) at a time.
      const perPage = 3;
      for (let i = 0; i < base.length; i += perPage) {
        pages.push(base.slice(i, i + perPage));
      }
    }
    // Pick the page under the current scrub time so hovering scrubs through
    // pages, defaulting to the first.
    return (
      pages.find(
        (p) =>
          scrubTimeMs >= p[0].startMs && scrubTimeMs < p[p.length - 1].endMs,
      ) ?? pages[0]
    );
  }, [bodyMode, scrubTimeMs, stripPunctuation, maxCharsPerLine, linesPerPage]);

  const renderContent = () => (
    <BasicBody
      tokens={tokens}
      containerWidth={containerWidth}
      containerHeight={containerHeight}
      bodyMode={bodyMode}
      animation={activeAnimation}
      previewTimeMs={scrubTimeMs}
      fontFamily={basicFontFamily}
      fontWeight={basicFontWeight}
      color={basicColor}
      highlightColor={basicHighlightColor}
      highlightBackgroundEnabled={basicHighlightBgEnabled}
      highlightBackgroundColor={basicHighlightBgColor}
      letterSpacing={basicLetterSpacing}
      lineHeight={basicLineHeight}
      strokeWidth={basicStrokeWidth}
      strokeColor={basicStrokeColor}
      emphasisStrokeWidth={basicEmphasisStrokeWidth}
      emphasisStrokeColor={basicEmphasisStrokeColor}
      emphasisShadowMode={basicEmphasisShadowMode}
      highlightCornerRadius={basicHighlightCornerRadius}
      highlightPadding={basicHighlightPadding}
      containerBackgroundColor={basicContainerBgColor}
      containerBackgroundOpacity={basicContainerBgOpacity}
      backgroundCornerRadius={basicBackgroundCornerRadius}
      backgroundPadding={basicBackgroundPadding}
      textShadow={textShadow}
      fitToWidth={maxCharsPerLine != null}
      maxCharsPerLine={maxCharsPerLine}
      textTransform={textCase}
    />
  );

  return (
    <AbsoluteFill>
      <div
        style={{
          position: "absolute",
          left: offsetX,
          top: offsetY,
          width: containerWidth,
          height: containerHeight,
          textTransform: textCase !== "none" ? textCase : undefined,
          transform: scale !== 100 ? `scale(${scale / 100})` : undefined,
          transformOrigin: "center center",
          outline: showContainerBounds
            ? "2px solid rgba(84, 129, 232, 0.6)"
            : undefined,
          outlineOffset: showContainerBounds ? 4 : undefined,
          borderRadius: showContainerBounds ? 4 : undefined,
        }}
      >
        {renderContent()}
      </div>
    </AbsoluteFill>
  );
};
