import React from "react";
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";
import { measureText } from "@remotion/layout-utils";
import type { BodyMode, EmphasisToken } from "../shared/caption-types";
import type { CaptionAnimation } from "../shared/caption-animations";
import {
  DEFAULT_ANIMATION,
  getAnimationStyle,
  animationResultToStyle,
} from "../shared/caption-animations";
import { getStyleMetrics } from "../shared/caption-sizing";
import { manualLines, packLines } from "../../create-context-aware-captions";
import {
  resolveTextShadow,
  resolveTextBackground,
} from "../../../../utils/text/text-style";

/**
 * Basic body mode renderer.
 *
 * Follows the same layout rules as EditorialBody (sizing, line grouping,
 * animation system) but replaces editorial styling (italic, glow, palette)
 * with simple word-by-word highlight coloring.
 *
 * - Line by Line: lines animate in together, active word gets highlightColor
 * - Line by Word: each word animates in, active word gets highlightColor
 * - Word by Word: single active word shown in primary color
 */
export const BasicBody: React.FC<{
  tokens: EmphasisToken[];
  containerWidth: number;
  containerHeight: number;
  palette?: string[];
  bodyMode?: BodyMode;
  scaleBaseWidth?: number;
  /** Body size in px (CaptionsItem.fontPx). Omit for the frame-derived size. */
  fontPx?: number;
  /** Wrap width in px at scaleBaseWidth (CaptionsItem.wrapWidthPx). Omit for the font-scaled wrap. */
  wrapWidthPx?: number;
  animation?: CaptionAnimation;
  showBackground?: boolean;
  /** Primary text color */
  color?: string;
  /** Active word highlight color */
  highlightColor?: string;
  /** Font family */
  fontFamily?: string;
  /** Font weight (e.g. "600"); defaults to 600 for back-compat */
  fontWeight?: string;
  /** Whether to show highlight background box */
  highlightBackgroundEnabled?: boolean;
  /** Words already said keep the highlight colour, not only the current word. */
  highlightSpoken?: boolean;
  /** Color for highlight background box */
  highlightBackgroundColor?: string;
  /** Extra letter spacing in px (scaled with the caption). Omit for default. */
  letterSpacing?: number;
  /** Line-height multiplier. Omit to use the size-derived default. */
  lineHeight?: number;
  /** Text stroke (outline) width in px, scaled with the caption. 0/omit = off. */
  strokeWidth?: number;
  /** Text stroke (outline) color. */
  strokeColor?: string;
  /** Emphasis (active) word's own stroke width. Omit = inherit base stroke. */
  emphasisStrokeWidth?: number;
  /** Emphasis (active) word's own stroke color. Omit = inherit strokeColor. */
  emphasisStrokeColor?: string;
  /** Emphasis (active) word's own shadow preset. Omit = inherit base shadow. */
  emphasisShadowMode?: "none" | "soft" | "hard";
  /** Highlight-box corner radius (px, scaled). Omit = built-in default. */
  highlightCornerRadius?: number;
  /** Highlight-box padding (px, scaled). Omit = built-in default. */
  highlightPadding?: number;
  /** Container background color (a box behind the whole text block). */
  containerBackgroundColor?: string;
  /** Container background opacity (0–1). 0/omit = no container box. */
  containerBackgroundOpacity?: number;
  /** Container background corner radius (px, scaled). */
  backgroundCornerRadius?: number;
  /** Container background padding (px, scaled). */
  backgroundPadding?: number;
  previewTimeMs?: number;
  textShadow?: string;
  /**
   * The page is exact (shown as cut): shrink the font if its longest line would
   * overflow — the whole page in Single Line, else each maxCharsPerLine line.
   */
  fitToWidth?: boolean;
  /** Wrap at this many characters (exact pages cut with the setting). */
  maxCharsPerLine?: number;
  /** Manual line breaks (word positions in `tokens`); win over maxCharsPerLine. */
  lineBreaks?: number[];
  /** Case transform applied by the parent; needed to measure for fitOneLine. */
  textTransform?: "uppercase" | "none" | "capitalize" | "lowercase";
}> = ({
  tokens,
  containerWidth,
  containerHeight,
  bodyMode = "line-word",
  scaleBaseWidth,
  fontPx,
  wrapWidthPx,
  animation,
  color = "#ffffff",
  highlightColor = "#39E508",
  fontFamily = "TikTok Sans",
  fontWeight = "600",
  highlightBackgroundEnabled = false,
  highlightSpoken = false,
  highlightBackgroundColor = "#39E508",
  letterSpacing,
  lineHeight,
  strokeWidth,
  strokeColor = "#000000",
  emphasisStrokeWidth,
  emphasisStrokeColor,
  emphasisShadowMode,
  highlightCornerRadius,
  highlightPadding,
  containerBackgroundColor,
  containerBackgroundOpacity,
  backgroundCornerRadius,
  backgroundPadding,
  previewTimeMs,
  textShadow,
  fitToWidth,
  maxCharsPerLine,
  lineBreaks,
  textTransform,
}) => {
  const frame = useCurrentFrame();
  const {
    fps,
    width: compositionWidth,
    height: compositionHeight,
  } = useVideoConfig();

  const currentTimeMs = previewTimeMs ?? (frame / fps) * 1000;
  const effectiveFrame =
    previewTimeMs != null ? (previewTimeMs / 1000) * fps : frame;
  const anim = animation ?? DEFAULT_ANIMATION;

  // fontPx pages scale every size (font, stroke, gaps) from that body size instead
  // of the frame-derived one; the box resize factor still applies on top.
  const sizeFactor =
    fontPx != null
      ? fontPx /
        getStyleMetrics(compositionWidth, compositionHeight, "body").fontSize
      : 1;
  const boxFactor = scaleBaseWidth ? containerWidth / scaleBaseWidth : 1;
  const scaleFactor = boxFactor * sizeFactor;

  // Text stroke (outline). Width scales with the caption like the font does.
  // paintOrder:"stroke" paints the outline behind the fill so glyphs stay crisp.
  const strokeStyle: React.CSSProperties =
    strokeWidth && strokeWidth > 0
      ? {
          WebkitTextStroke: `${strokeWidth * scaleFactor}px ${strokeColor}`,
          paintOrder: "stroke",
        }
      : {};

  // Per-target overrides for the emphasis (active) word. When unset, the
  // emphasis word inherits the base stroke/shadow (identical look to today).
  const emphasisStrokeStyle: React.CSSProperties =
    emphasisStrokeWidth == null
      ? strokeStyle
      : emphasisStrokeWidth > 0
        ? {
            WebkitTextStroke: `${emphasisStrokeWidth * scaleFactor}px ${
              emphasisStrokeColor ?? strokeColor
            }`,
            paintOrder: "stroke",
          }
        : {};
  const emphasisTextShadow =
    emphasisShadowMode == null
      ? textShadow
      : emphasisShadowMode === "hard"
        ? resolveTextShadow({
            color: "#000000",
            opacity: 0.85,
            blur: 0,
            offsetX: 4,
            offsetY: 4,
          })
        : emphasisShadowMode === "soft"
          ? resolveTextShadow({
              color: "#000000",
              opacity: 0.6,
              blur: 12,
              offsetX: 2,
              offsetY: 2,
            })
          : "none";

  // Container background: a static filled box hugging the whole text block
  // (single-line / line / line-word). Padding is real padding on the block-level
  // text div — it's static (not per-word), so there's no karaoke reflow.
  const containerBg = resolveTextBackground({
    color: containerBackgroundColor,
    opacity: containerBackgroundOpacity,
  });
  const hasContainerBg = containerBg !== "transparent";
  const containerBgStyle: React.CSSProperties = hasContainerBg
    ? {
        backgroundColor: containerBg,
        borderRadius: `${Math.round((backgroundCornerRadius ?? 12) * scaleFactor)}px`,
        padding: `${Math.round(
          (backgroundPadding ?? 10) * 0.6 * scaleFactor,
        )}px ${Math.round((backgroundPadding ?? 10) * scaleFactor)}px`,
      }
    : {};

  // --- WORD-BY-WORD: show only the single active word in primary color ---
  if (bodyMode === "word") {
    const wordMetrics = getStyleMetrics(
      compositionWidth,
      compositionHeight,
      "word",
    );
    const scaledWordFontSize = Math.round(wordMetrics.fontSize * scaleFactor);
    const activeToken = tokens.find(
      (t) => t.startMs <= currentTimeMs && currentTimeMs < t.endMs,
    );
    const wordAnimStyle = activeToken
      ? animationResultToStyle(
          getAnimationStyle(
            effectiveFrame,
            fps,
            activeToken.startMs,
            activeToken.endMs,
            { ...anim, stagger: 0 },
            0,
            scaledWordFontSize,
            compositionWidth,
          ),
        )
      : { opacity: 0 };

    return (
      <AbsoluteFill>
        <div
          style={{
            width: containerWidth,
            height: containerHeight,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          {activeToken && (
            <span
              style={{
                fontFamily: `'${fontFamily}', sans-serif`,
                fontWeight,
                fontSize: scaledWordFontSize,
                color,
                ...(letterSpacing != null
                  ? { letterSpacing: letterSpacing * scaleFactor }
                  : {}),
                ...(textShadow != null && textShadow !== "none"
                  ? { textShadow }
                  : {}),
                ...strokeStyle,
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                // Tight line box so the box padding wraps the glyphs evenly
                // instead of the font's tall ascender/descender leading.
                lineHeight: 1,
                transformOrigin: "center center",
                ...wordAnimStyle,
                // Container background hugs the single word (with padding/radius).
                ...containerBgStyle,
              }}
            >
              {activeToken.text}
            </span>
          )}
        </div>
      </AbsoluteFill>
    );
  }

  // --- LINE-BY-LINE and LINE-BY-WORD share the same layout ---
  const bodyMetrics = getStyleMetrics(
    compositionWidth,
    compositionHeight,
    "body",
  );
  // A set wrap width holds its line width whatever the font size (trend pages match the
  // trend's lines); without it the wrap shrinks with the font, as every caption did before.
  const scaledMaxWrapWidth =
    wrapWidthPx != null
      ? Math.round(wrapWidthPx * boxFactor)
      : Math.round(bodyMetrics.maxWrapWidth * scaleFactor);
  const isSingleLine = bodyMode === "single-line";
  // Explicit lines: the user's manual breaks, else the page's character
  // setting (wrap where pagination assumed), instead of the halfway split / CSS
  // wrap. Same rule as pageLines, which the Pages panel shows.
  const charLines = isSingleLine
    ? null
    : (manualLines(tokens, lineBreaks) ??
      (maxCharsPerLine && tokens.length > 0
        ? packLines(tokens, maxCharsPerLine)
        : null));
  // An exact page's longest line can run wider than the safe width at the base
  // size (a hand-made Single Line page, or a large character setting): shrink
  // it to fit instead of overflowing. Pages saved before exactPage never take
  // this path.
  const widestLine = (charLines ?? (isSingleLine ? [tokens] : []))
    .map((line) => line.map((t) => t.text).join(" "))
    .reduce((a, b) => (b.length > a.length ? b : a), "");
  const baseBodyFontSize = Math.round(bodyMetrics.fontSize * scaleFactor);
  const scaledBodyFontSize =
    fitToWidth && widestLine
      ? fitFontToWidth(
          widestLine,
          baseBodyFontSize,
          scaledMaxWrapWidth,
          fontFamily,
          fontWeight,
          (letterSpacing ?? 0) * scaleFactor,
          textTransform,
        )
      : baseBodyFontSize;
  const isLine = bodyMode === "line";
  // Full Page: the whole page is on screen from its first frame and enters as
  // one block. Same content as Line by Line — it just doesn't hold the second
  // line back to arrive on its own timing.
  const isPage = bodyMode === "page";

  // Single Line enters as ONE unit — animate the whole text block, not each
  // word, so scale/stamp effects move the line together instead of ballooning
  // each word around its own center. This is measurement-free so the container
  // transform is present from the entrance's first frame. Line by Line does the
  // same thing but PER visual line (see useLineContainers below): each line's
  // container carries the entrance, gated on that line's first word — restoring
  // the staggered per-line reveal without the async-measurement glitch that made
  // fast springs like stamp balloon each word for a frame. Word / line-word keep
  // per-word entrance; typewriter is per-word by nature so it's excluded here.
  // Full Page joins Single Line here: one entrance for the whole block, so no
  // word or line arrives after any other.
  const blockEntrance =
    (isSingleLine || isPage) && anim.type !== "typewriter" && tokens.length > 0;

  // Line by Line: split the page into TWO balanced lines synchronously (no ref
  // measurement) and give each line its own entrance container so it can animate
  // in on its own first-word timing. A page is at most ~6 words, so two lines is
  // the intended look; a 1-word page stays a single line.
  const useLineContainers =
    isLine && anim.type !== "typewriter" && tokens.length > 0;
  const lineGroups: EmphasisToken[][] = useLineContainers
    ? charLines
      ? charLines
      : tokens.length <= 1
        ? [tokens]
        : [
            tokens.slice(0, Math.ceil(tokens.length / 2)),
            tokens.slice(Math.ceil(tokens.length / 2)),
          ]
    : [];
  const lineContainerAnim = (startMs: number): React.CSSProperties =>
    animationResultToStyle(
      getAnimationStyle(
        effectiveFrame,
        fps,
        startMs,
        Number.MAX_SAFE_INTEGER,
        { ...anim, stagger: 0 },
        0,
        scaledBodyFontSize,
        compositionWidth,
      ),
    );

  // Karaoke active word (Single Line): the last word whose start has passed, so
  // exactly one word is lit at a time and the highlight advances cleanly.
  let singleLineActiveIndex = 0;
  if (isSingleLine) {
    for (let k = 0; k < tokens.length; k++) {
      if (tokens[k].startMs <= currentTimeMs) singleLineActiveIndex = k;
      else break;
    }
  }

  const blockAnim = blockEntrance
    ? animationResultToStyle(
        getAnimationStyle(
          effectiveFrame,
          fps,
          tokens[0].startMs,
          Number.MAX_SAFE_INTEGER,
          { ...anim, stagger: 0 },
          0,
          scaledBodyFontSize,
          compositionWidth,
        ),
      )
    : null;

  // Per-word entrance for word / line-word (and typewriter in any mode). Empty
  // when the block owns the entrance.
  const perWordEntrance = (i: number): React.CSSProperties =>
    blockEntrance
      ? {}
      : animationResultToStyle(
          getAnimationStyle(
            effectiveFrame,
            fps,
            tokens[i].startMs,
            Number.MAX_SAFE_INTEGER,
            { ...anim, stagger: 0 },
            0,
            scaledBodyFontSize,
            compositionWidth,
          ),
        );

  // Render one word span. `entranceStyle` is the entrance transform (empty when
  // a parent line/single-line container owns the entrance). `isLast` drops the
  // trailing margin so the line/box stays centered.
  const renderWord = (
    token: (typeof tokens)[number],
    i: number,
    isLast: boolean,
    entranceStyle: React.CSSProperties,
  ) => {
    const isActive = isSingleLine
      ? highlightSpoken
        ? i <= singleLineActiveIndex
        : i === singleLineActiveIndex
      : token.startMs <= currentTimeMs &&
        (highlightSpoken || currentTimeMs < token.endMs);
    const showBg = isActive && highlightBackgroundEnabled;
    const tokenColor = isActive && !showBg ? highlightColor : color;
    const wordStrokeStyle = isActive ? emphasisStrokeStyle : strokeStyle;
    const wordShadow = isActive ? emphasisTextShadow : textShadow;
    const boxSpread =
      highlightPadding != null
        ? Math.round(highlightPadding * scaleFactor)
        : Math.max(2, Math.round(scaledBodyFontSize * 0.12));
    const boxRadius =
      highlightCornerRadius != null
        ? `${Math.round(highlightCornerRadius * scaleFactor)}px`
        : "0.22em";
    return (
      <span
        key={i}
        style={{
          fontFamily: `'${fontFamily}', sans-serif`,
          fontWeight,
          fontSize: scaledBodyFontSize,
          color: tokenColor,
          ...(wordShadow != null && wordShadow !== "none"
            ? { textShadow: wordShadow }
            : {}),
          ...wordStrokeStyle,
          display: "inline-block",
          transformOrigin: "center center",
          marginRight: !isLast ? `${scaledBodyFontSize * 0.25}px` : undefined,
          ...entranceStyle,
          // Box mode: draw the highlight box with a solid box-shadow "spread"
          // (fills the padding zone) instead of real padding — box-shadow takes
          // ZERO layout space, so the line never reflows as the highlight moves.
          ...(showBg
            ? {
                backgroundColor: highlightBackgroundColor,
                borderRadius: boxRadius,
                boxShadow: `0 0 0 ${boxSpread}px ${highlightBackgroundColor}`,
              }
            : {}),
        }}
      >
        {token.text}
      </span>
    );
  };

  return (
    <AbsoluteFill>
      <div
        style={{
          width: containerWidth,
          height: containerHeight,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <div
          style={{
            textAlign: "center",
            // Single-line inside a container box: tighten the line box to 1 so the
            // box padding wraps the glyphs evenly (avoids the descender/leading gap).
            // Multi-line keeps its real line-height for correct line spacing.
            lineHeight:
              hasContainerBg && isSingleLine
                ? 1
                : (lineHeight ?? bodyMetrics.lineHeight),
            fontSize: scaledBodyFontSize,
            fontFamily: `'${fontFamily}', sans-serif`,
            fontWeight,
            color,
            maxWidth:
              isSingleLine || useLineContainers || charLines
                ? undefined
                : scaledMaxWrapWidth,
            whiteSpace: isSingleLine ? "nowrap" : undefined,
            ...(letterSpacing != null
              ? { letterSpacing: letterSpacing * scaleFactor }
              : {}),
            ...containerBgStyle,
            // Single Line & Line animate as one block unit.
            ...(blockAnim ?? {}),
            ...(blockAnim ? { transformOrigin: "center center" } : {}),
          }}
        >
          {useLineContainers
            ? (() => {
                // Each visual line is its own nowrap container carrying the
                // entrance for that line, gated on its first word's startMs.
                // Track a running flat index so renderWord's `i` still maps to
                // the original token order (keys, active-word timing).
                let flatIndex = 0;
                return lineGroups.map((group, li) => {
                  const start = flatIndex;
                  const lineNode = (
                    <div
                      key={li}
                      style={{
                        whiteSpace: "nowrap",
                        transformOrigin: "center center",
                        ...lineContainerAnim(group[0].startMs),
                      }}
                    >
                      {group.map((token, gi) =>
                        renderWord(
                          token,
                          start + gi,
                          gi === group.length - 1,
                          {},
                        ),
                      )}
                    </div>
                  );
                  flatIndex += group.length;
                  return lineNode;
                });
              })()
            : charLines
              ? (() => {
                  // Explicit lines at the character setting; words keep their
                  // own entrance (or the block's, in Full Page).
                  let flatIndex = 0;
                  return charLines.map((line, li) => {
                    const start = flatIndex;
                    flatIndex += line.length;
                    return (
                      <div key={li} style={{ whiteSpace: "nowrap" }}>
                        {line.map((token, gi) =>
                          renderWord(
                            token,
                            start + gi,
                            gi === line.length - 1,
                            perWordEntrance(start + gi),
                          ),
                        )}
                      </div>
                    );
                  });
                })()
              : tokens.map((token, i) =>
                  renderWord(
                    token,
                    i,
                    i === tokens.length - 1,
                    perWordEntrance(i),
                  ),
                )}
        </div>
      </div>
    </AbsoluteFill>
  );
};

// Largest font size (up to `fontSize`) at which `text` fits `maxWidth` on one
// line. Words render with a 0.25em gap, close to a space, so a plain measure
// with a small margin is enough.
function fitFontToWidth(
  text: string,
  fontSize: number,
  maxWidth: number,
  fontFamily: string,
  fontWeight: string,
  letterSpacing: number,
  textTransform?: "uppercase" | "none" | "capitalize" | "lowercase",
): number {
  const { width } = measureText({
    text,
    fontSize,
    fontFamily,
    fontWeight,
    letterSpacing: `${letterSpacing}px`,
    textTransform,
  });
  if (width <= maxWidth) return fontSize;
  return Math.max(1, Math.floor(fontSize * (maxWidth / width) * 0.95));
}
