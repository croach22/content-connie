import { useContext, useMemo } from "react";
import { useCurrentFrame, useVideoConfig } from "remotion";
import { measureText } from "@remotion/layout-utils";
import {
  TextItemEditingContext,
  TextItemHoverPreviewContext,
} from "../../context-provider";
import { turnFontStyleIntoCss } from "../../inspector/controls/font-style-controls/font-style-controls";
import { FontInfoContext } from "../../utils/text/font-info";
import { loadFontFromTextItem } from "../../utils/text/load-font-from-text-item";
import {
  resolveTextBackground,
  resolveTextShadow,
} from "../../utils/text/text-style";
import {
  calculateFadeInOpacity,
  calculateFadeOutOpacity,
} from "../video/calculate-fade";
import {
  getEnterProgress,
  getExitProgress,
  applyEnterAnimation,
  applyExitAnimation,
  getExitAnimation,
  animationResultToStyle,
} from "../captions/templates/shared/caption-animations";
import type { CaptionAnimation } from "../captions/templates/shared/caption-animations";
import { overrideTextItemWithHoverPreview } from "./override-text-item-with-hover-preview";
import { CanvasTextEditor } from "./text-editor";
import { NameCard } from "./name-card";
import { TextItem } from "./text-item-type";

export const TextLayer = ({
  item: itemWithoutHoverPreview,
}: {
  item: TextItem;
}) => {
  if (itemWithoutHoverPreview.type !== "text") {
    throw new Error("Item is not a text");
  }

  const frame = useCurrentFrame();
  const { fps, durationInFrames, width: compositionWidth } = useVideoConfig();

  const textItemHoverPreview = useContext(TextItemHoverPreviewContext);
  const item = useMemo(
    () =>
      overrideTextItemWithHoverPreview({
        textItem: itemWithoutHoverPreview,
        hoverPreview: textItemHoverPreview,
      }),
    [itemWithoutHoverPreview, textItemHoverPreview],
  );

  // Fade-based opacity (legacy fade in/out)
  const fadeOpacity = useMemo(() => {
    const inOpacity = calculateFadeInOpacity({
      currentFrame: frame,
      fadeInDurationInSeconds: item.fadeInDurationInSeconds,
      framesPerSecond: fps,
    });
    const outOpacity = calculateFadeOutOpacity({
      currentFrame: frame,
      fadeOutDurationInSeconds: item.fadeOutDurationInSeconds,
      framesPerSecond: fps,
      totalDurationInFrames: durationInFrames,
    });
    return inOpacity * outOpacity * item.opacity;
  }, [
    item.fadeInDurationInSeconds,
    fps,
    frame,
    item.opacity,
    durationInFrames,
    item.fadeOutDurationInSeconds,
  ]);

  // Rich animation styles (from caption animation system)
  const animationStyle = useMemo(() => {
    const animType = item.animationType;
    if (!animType || animType === "none") {
      return null;
    }

    const animation: CaptionAnimation = {
      type: animType,
      duration: item.animationDuration ?? 250,
      easing: item.animationEasing ?? "ease-out",
      stagger: 0,
    };

    // Item starts at frame 0 relative to its own Sequence, ends at durationInFrames
    const itemDurationMs = (durationInFrames / fps) * 1000;

    const enterProgress = getEnterProgress(frame, fps, 0, animation, 0);

    const exitAnimation: CaptionAnimation = {
      ...animation,
      type: getExitAnimation(animation.type),
    };
    const exitProgress = getExitProgress(
      frame,
      fps,
      itemDurationMs,
      exitAnimation,
    );

    const isSpring = animation.easing === "spring";
    const isSettled = isSpring
      ? Math.abs(enterProgress - 1) < 0.005
      : enterProgress >= 1;

    if (!isSettled) {
      return animationResultToStyle(
        applyEnterAnimation(
          animation.type,
          enterProgress,
          item.fontSize,
          compositionWidth,
        ),
      );
    }

    if (exitProgress < 1) {
      return animationResultToStyle(
        applyExitAnimation(
          animation.type,
          exitProgress,
          item.fontSize,
          compositionWidth,
        ),
      );
    }

    return null;
  }, [
    item.animationType,
    item.animationDuration,
    item.animationEasing,
    item.fontSize,
    frame,
    fps,
    durationInFrames,
    compositionWidth,
  ]);

  // Combine fade opacity with animation opacity
  const finalOpacity =
    animationStyle?.opacity != null
      ? (animationStyle.opacity as number) * item.opacity
      : fadeOpacity;

  const backgroundColor = useMemo(
    () =>
      resolveTextBackground({
        color: item.backgroundColor,
        opacity: item.backgroundOpacity,
      }),
    [item.backgroundColor, item.backgroundOpacity],
  );

  const textShadow = useMemo(
    () =>
      resolveTextShadow({
        color: item.shadowColor,
        opacity: item.shadowOpacity,
        blur: item.shadowBlur,
        offsetX: item.shadowOffsetX,
        offsetY: item.shadowOffsetY,
      }),
    [
      item.shadowColor,
      item.shadowOpacity,
      item.shadowBlur,
      item.shadowOffsetX,
      item.shadowOffsetY,
    ],
  );

  const context = useContext(FontInfoContext);
  const textItemEditing = useContext(TextItemEditingContext);

  loadFontFromTextItem({
    fontFamily: item.fontFamily,
    fontVariant: item.fontStyle.variant,
    fontWeight: item.fontStyle.weight,
    fontInfosDuringRendering: context[item.fontFamily] ?? null,
  });

  // Width-fitting: each line gets its own font size to fill container width
  // Must be before early returns for hook stability
  const widthFittedLines = useMemo(() => {
    if (!item.widthFitting) return null;
    const REFERENCE = 100;
    const targetWidth = item.width * 0.96;
    const lines = item.text.split("\n").filter((l) => l.trim().length > 0);
    if (lines.length === 0) return null;
    return lines.map((line) => {
      const displayText =
        item.textTransform === "uppercase" ? line.toUpperCase() : line;
      try {
        const { width: measured } = measureText({
          text: displayText,
          fontSize: REFERENCE,
          fontFamily: item.fontFamily,
          fontWeight: item.fontStyle.weight,
          additionalStyles: {
            fontStyle:
              item.fontStyle.variant === "italic" ? "italic" : "normal",
            letterSpacing: `${item.letterSpacing}px`,
            display: "inline",
            whiteSpace: "pre",
          },
        });
        const fontSize =
          measured > 0
            ? Math.round((targetWidth / measured) * REFERENCE)
            : item.fontSize;
        return { text: line, fontSize };
      } catch {
        return { text: line, fontSize: item.fontSize };
      }
    });
  }, [
    item.widthFitting,
    item.text,
    item.width,
    item.fontFamily,
    item.fontStyle,
    item.letterSpacing,
    item.fontSize,
    item.textTransform,
  ]);

  if (item.id === textItemEditing) {
    return <CanvasTextEditor item={item} />;
  }

  if (item.card) {
    return <NameCard item={{ ...item, card: item.card }} opacity={finalOpacity} />;
  }

  // Scale font when container has been corner-dragged (scaleBaseWidth set)
  const scaleFactor = item.scaleBaseWidth
    ? item.width / item.scaleBaseWidth
    : 1;
  const scaledFontSize = Math.round(item.fontSize * scaleFactor);
  const scaledLetterSpacing = item.letterSpacing * scaleFactor;
  const scaledStrokeWidth = item.strokeWidth * scaleFactor;
  const scaledBorderRadius = (item.borderRadius ?? 0) * scaleFactor;
  const scaledPadding = (item.padding ?? 0) * scaleFactor;

  // Single-shadow rule: when a background fill is present the shadow renders on
  // the container box; otherwise it renders on the text glyphs. Same resolved
  // CSS string works for both `box-shadow` and `text-shadow`.
  const hasFill = (item.backgroundOpacity ?? 0) > 0;

  // Build transform: combine rotation with animation transform
  const baseRotation = `rotate(${item.rotation}deg)`;
  const animTransform = animationStyle?.transform;
  const transform = animTransform
    ? `${baseRotation} ${animTransform}`
    : baseRotation;

  return (
    <div
      dir={item.direction}
      style={{
        fontSize: scaledFontSize,
        color: item.color,
        lineHeight: String(item.lineHeight),
        letterSpacing: `${scaledLetterSpacing}px`,
        left: item.left,
        top: item.top,
        width: item.width,
        height: item.height,
        position: "absolute",
        whiteSpace: item.widthFitting ? "pre" : "pre-wrap",
        // NOTE: no `text-wrap: balance` — the box is sized from a greedy wrap
        // (autofit-text/layoutText), so the render must wrap greedily too.
        // Balancing narrows the widest line and would leave the box wider than
        // the text (visible left/right gap even at padding 0).
        display: "block",
        fontFamily: item.fontFamily,
        ...turnFontStyleIntoCss(item.fontStyle),
        overflow: "visible",
        wordWrap: item.widthFitting ? undefined : "break-word",
        boxSizing: "border-box",
        userSelect: "none",
        textAlign: item.align,
        textTransform: item.textTransform ?? undefined,
        opacity: finalOpacity,
        transform,
        transformOrigin: "center center",
        backgroundColor,
        borderRadius: scaledBorderRadius,
        padding: scaledPadding,
        textShadow: hasFill ? undefined : textShadow,
        boxShadow: hasFill ? textShadow : undefined,
        WebkitTextStroke: scaledStrokeWidth
          ? `${scaledStrokeWidth}px ${item.strokeColor}`
          : "0",
        paintOrder: "stroke",
        ...(animationStyle?.filter ? { filter: animationStyle.filter } : {}),
        ...(animationStyle?.clipPath
          ? { clipPath: animationStyle.clipPath }
          : {}),
      }}
    >
      {widthFittedLines
        ? widthFittedLines.map((line, i) => (
            <div
              key={i}
              style={{
                fontSize: line.fontSize,
                lineHeight: String(item.lineHeight),
                whiteSpace: "nowrap",
              }}
            >
              {line.text}
            </div>
          ))
        : item.text}
    </div>
  );
};
