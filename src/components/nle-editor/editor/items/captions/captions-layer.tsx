import React, { useContext, useMemo } from "react";
import { Sequence, useCurrentFrame, useVideoConfig } from "remotion";
import { CaptionAsset } from "../../assets/assets";
import { TextItemHoverPreviewContext } from "../../context-provider";
import { CaptionPreviewContext } from "../../caption-preview-context";
import { FontInfoContext } from "../../utils/text/font-info";
import { useLoadFontFromTextItem } from "../../utils/text/load-font-from-text-item";
import { useAssetFromAssetId } from "../../utils/use-context";
import { EditorStarterItem } from "../item-type";
import {
  calculateFadeInOpacity,
  calculateFadeOutOpacity,
} from "../video/calculate-fade";
import { CaptionPage } from "./caption-page";
import { overrideCaptionsItemWithHoverPreview } from "./override-captions-item-with-hover-preview";
import { BasicBody } from "./templates/basic/basic-body";
import { FlowPage } from "./templates/flow/flow-page";
import type { EmphasisToken } from "./templates/shared/caption-types";
import type { CaptionsItem } from "./captions-item-type";
import { createContextAwareCaptions } from "./create-context-aware-captions";
import { classifyTokens } from "./templates/shared/classify-tokens";
import { resolveTextShadow } from "../../utils/text/text-style";
import {
  DEFAULT_ANIMATION,
  type CaptionAnimation,
} from "./templates/shared/caption-animations";
export const CaptionsLayer = ({
  item: itemWithoutHoverPreview,
}: {
  item: EditorStarterItem;
}) => {
  if (itemWithoutHoverPreview.type !== "captions") {
    throw new Error("Item is not captions");
  }

  const textItemHoverPreview = useContext(TextItemHoverPreviewContext);
  // While the caption composer is showing a live preview, hide the real
  // captions so the preview doesn't double-expose over them.
  const { config: captionPreview } = useContext(CaptionPreviewContext);
  const item = useMemo(() => {
    return overrideCaptionsItemWithHoverPreview(
      itemWithoutHoverPreview,
      textItemHoverPreview,
    );
  }, [itemWithoutHoverPreview, textItemHoverPreview]);

  const captionAsset = useAssetFromAssetId(item.assetId) as CaptionAsset;
  const context = useContext(FontInfoContext);

  const loaded = useLoadFontFromTextItem({
    fontFamily: item.fontFamily,
    fontVariant: item.fontStyle.variant,
    fontWeight: item.fontStyle.weight,
    fontInfosDuringRendering: context[item.fontFamily] ?? null,
  });

  const frame = useCurrentFrame();
  const { fps, durationInFrames: totalDurationInFrames } = useVideoConfig();

  const opacity = useMemo(() => {
    const inOpacity = calculateFadeInOpacity({
      currentFrame: frame,
      fadeInDurationInSeconds: item.fadeInDurationInSeconds,
      framesPerSecond: fps,
    });
    const outOpacity = calculateFadeOutOpacity({
      currentFrame: frame,
      fadeOutDurationInSeconds: item.fadeOutDurationInSeconds,
      framesPerSecond: fps,
      totalDurationInFrames: totalDurationInFrames,
    });
    return inOpacity * outOpacity * item.opacity;
  }, [
    item.fadeInDurationInSeconds,
    fps,
    frame,
    item.opacity,
    totalDurationInFrames,
    item.fadeOutDurationInSeconds,
  ]);

  // Only the basic (default) template survives. A basic caption with a bodyMode
  // renders through BasicBody; the legacy word-page path (CaptionPage) handles
  // captions without a bodyMode.
  const captionsItemPre = item as CaptionsItem;
  const isBasicWithBody = captionsItemPre.bodyMode != null;

  const style: React.CSSProperties = useMemo(() => {
    return {
      position: "absolute",
      left: item.left,
      top: item.top,
      width: item.width,
      height: item.height,
      opacity: opacity,
      transform: `rotate(${item.rotation}deg)`,
      // BasicBody applies its own stroke internally; the legacy CaptionPage
      // path needs the stroke on the wrapper.
      ...(isBasicWithBody
        ? {}
        : {
            WebkitTextStroke: item.strokeWidth
              ? `${item.strokeWidth}px ${item.strokeColor}`
              : "0",
            paintOrder: "stroke",
          }),
    };
  }, [item, opacity, isBasicWithBody]);

  const { pages } = createContextAwareCaptions(captionAsset.captions, {
    singleLine: captionsItemPre.bodyMode === "single-line",
    // keepPages (trend pages) and exactPage (pages set by hand) both mean the
    // item is already one page: never re-cut it.
    exact:
      captionsItemPre.exactPage === true || captionsItemPre.keepPages === true,
  });

  if (captionsItemPre.flow) {
    if (!loaded || captionPreview != null) {
      return null;
    }
    // page tokens on the page's own clock, as the flow layout times its words
    const off = captionsItemPre.captionStartInSeconds * 1000;
    const tokens = captionAsset.captions
      .filter((t) => t.text.trim())
      .map((t) => ({
        text: t.text.trim(),
        startMs: t.startMs - off,
        endMs: t.endMs - off,
      }));
    return (
      <div
        style={{ position: "absolute", inset: 0, opacity }}
        className="select-none"
      >
        <FlowPage
          flow={captionsItemPre.flow}
          tokens={tokens}
          centreY={item.top + item.height / 2}
        />
      </div>
    );
  }

  if (!loaded && !isBasicWithBody) {
    return null;
  }

  // Composer is previewing → hide the real captions to avoid double-exposure.
  if (captionPreview != null) {
    return null;
  }

  const textTransform = captionsItemPre.textTransform ?? undefined;
  const captionScale = captionsItemPre.captionScale ?? 100;

  return (
    <div style={style} className="select-none">
      <div
        style={{
          // Fill the caption box. Needed because the scale transform below makes
          // this div the containing block for BasicBody's AbsoluteFill — without
          // an explicit height that block collapses to 0 and the (vertically
          // centered) text spills out the TOP, so a scaled caption sits higher
          // than the preview. Matching the box height keeps it centered at any
          // scale, like the preview.
          width: "100%",
          height: "100%",
          textTransform,
          transform:
            captionScale !== 100 ? `scale(${captionScale / 100})` : undefined,
          transformOrigin: "center center",
        }}
      >
        {pages.map((page, index) => {
          const nextPage = pages[index + 1] ?? null;
          const captionOffsetInSeconds = item.captionStartInSeconds;

          const rawStartFrame =
            (page.startMs / 1000) * fps - captionOffsetInSeconds * fps;
          // Tolerance: ms↔frame float error must not push an exact edge a frame over (blank caption frames).
          const clampedStartFrame = Math.max(0, Math.ceil(rawStartFrame - 1e-6));

          // Determine natural end of this page in ms: last token end, capped by next page start
          const lastTokenEndMs = page.tokens.reduce((max, t) => {
            return Math.max(max, t.toMs);
          }, page.startMs);
          const clipStartMs = Math.round(item.captionStartInSeconds * 1000); // 32.7*1000 is 32700.000…004, which drops the first word
          const clipEndMs = clipStartMs + (item.durationInFrames / fps) * 1000;
          const naturalPageEndMs = Math.min(
            nextPage ? nextPage.startMs : Number.POSITIVE_INFINITY,
            lastTokenEndMs,
          );
          const finalEndMs = Math.min(naturalPageEndMs, clipEndMs);

          const rawEndFrame =
            (finalEndMs / 1000) * fps - captionOffsetInSeconds * fps;
          const clampedEndFrame = Math.floor(
            Math.min(rawEndFrame, item.durationInFrames) + 1e-6,
          );

          // Offset between page start and clip start in ms, used by CaptionPage timing
          const sequenceStartOffsetMs = Math.max(0, clipStartMs - page.startMs);
          const sequenceEndOffsetMs = Math.max(0, clipEndMs - page.startMs);

          const durationInFrames = clampedEndFrame - clampedStartFrame;
          if (durationInFrames <= 0) {
            return null;
          }

          if (isBasicWithBody) {
            // Convert TikTok page tokens to EmphasisTokens
            const shownTokens = page.tokens.filter(
              (t) => t.fromMs - page.startMs >= sequenceStartOffsetMs,
            );
            // A timeline split can drop the page's first words: shift manual
            // line breaks so they still land before the same words.
            const droppedWords = page.tokens.length - shownTokens.length;
            const shownLineBreaks = (item as CaptionsItem).exactPage
              ? (item as CaptionsItem).lineBreaks
                  ?.map((b) => b - droppedWords)
                  .filter((b) => b > 0)
              : undefined;
            const emphasisTokens: EmphasisToken[] = classifyTokens(
              shownTokens.map((t) => ({
                text: t.text.trim(),
                startMs: t.fromMs - page.startMs,
                endMs: t.toMs - page.startMs,
                tier: "neutral" as const,
                italic: false,
              })),
            );

            const captionsItem = item as CaptionsItem;
            const animType =
              captionsItem.animationType ?? DEFAULT_ANIMATION.type;
            // Bounce and stamp need spring easing for their overshoot effect
            const defaultEasing =
              animType === "bounce" || animType === "stamp"
                ? ("spring" as const)
                : DEFAULT_ANIMATION.easing;
            // Typewriter snaps words in instantly — use very short duration
            const defaultDuration =
              animType === "typewriter" ? 50 : DEFAULT_ANIMATION.duration;
            const animation: CaptionAnimation = {
              type: animType,
              duration: captionsItem.animationDuration ?? defaultDuration,
              easing: captionsItem.animationEasing ?? defaultEasing,
              stagger:
                captionsItem.animationStagger ?? DEFAULT_ANIMATION.stagger,
            };

            // ensure no page overlap
            const styledStartFrame = clampedStartFrame;
            const styledDurationInFrames = clampedEndFrame - styledStartFrame;

            const textShadow = resolveTextShadow({
              color: captionsItem.shadowColor,
              opacity: captionsItem.shadowOpacity,
              blur: captionsItem.shadowBlur,
              offsetX: captionsItem.shadowOffsetX,
              offsetY: captionsItem.shadowOffsetY,
            });

            return (
              <Sequence
                key={index}
                from={styledStartFrame}
                durationInFrames={styledDurationInFrames}
              >
                <BasicBody
                  tokens={emphasisTokens}
                  containerWidth={item.width}
                  containerHeight={item.height}
                  bodyMode={captionsItem.bodyMode ?? "line-word"}
                  scaleBaseWidth={captionsItem.scaleBaseWidth}
                  fontPx={captionsItem.fontPx}
                  wrapWidthPx={captionsItem.wrapWidthPx}
                  animation={animation}
                  color={item.color}
                  highlightColor={item.highlightColor}
                  fontFamily={item.fontFamily}
                  fontWeight={captionsItem.fontStyle.weight}
                  highlightBackgroundEnabled={item.highlightBackgroundEnabled}
                  highlightSpoken={item.highlightSpoken}
                  highlightBackgroundColor={
                    item.highlightBackgroundColor ?? item.highlightColor
                  }
                  letterSpacing={item.letterSpacing}
                  lineHeight={item.lineHeight}
                  strokeWidth={item.strokeWidth}
                  strokeColor={item.strokeColor}
                  emphasisStrokeWidth={captionsItem.emphasisStrokeWidth}
                  emphasisStrokeColor={captionsItem.emphasisStrokeColor}
                  emphasisShadowMode={captionsItem.emphasisShadowMode}
                  highlightCornerRadius={captionsItem.highlightCornerRadius}
                  highlightPadding={captionsItem.highlightPadding}
                  containerBackgroundColor={captionsItem.backgroundColor}
                  containerBackgroundOpacity={captionsItem.backgroundOpacity}
                  backgroundCornerRadius={captionsItem.backgroundCornerRadius}
                  backgroundPadding={captionsItem.backgroundPadding}
                  textShadow={textShadow}
                  fitToWidth={captionsItem.exactPage}
                  maxCharsPerLine={
                    captionsItem.exactPage
                      ? captionsItem.maxCharsPerLine
                      : undefined
                  }
                  lineBreaks={shownLineBreaks}
                  textTransform={captionsItem.textTransform}
                />
              </Sequence>
            );
          }

          return (
            <Sequence
              key={index}
              from={clampedStartFrame}
              durationInFrames={durationInFrames}
            >
              <CaptionPage
                captionWidth={item.width}
                fontFamily={item.fontFamily}
                fontStyle={item.fontStyle}
                key={index}
                page={page}
                lineHeight={item.lineHeight}
                letterSpacing={item.letterSpacing}
                color={item.color}
                backgroundColor={item.backgroundColor ?? "#000000"}
                backgroundOpacity={item.backgroundOpacity ?? 0}
                direction={item.direction}
                align={item.align}
                fontSize={item.fontSize}
                highlightColor={item.highlightColor}
                highlightBackgroundColor={
                  item.highlightBackgroundColor ?? item.highlightColor
                }
                maxLines={item.maxLines}
                shadowColor={item.shadowColor ?? "#000000"}
                shadowOpacity={item.shadowOpacity ?? 0}
                shadowBlur={item.shadowBlur ?? 0}
                shadowOffsetX={item.shadowOffsetX ?? 0}
                shadowOffsetY={item.shadowOffsetY ?? 0}
                sequenceStartOffsetMs={sequenceStartOffsetMs}
                sequenceEndOffsetMs={sequenceEndOffsetMs}
                highlightBackgroundEnabled={
                  item.highlightBackgroundEnabled ?? false
                }
              />
            </Sequence>
          );
        })}
      </div>
    </div>
  );
};
