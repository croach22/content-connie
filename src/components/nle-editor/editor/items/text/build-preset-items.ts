import type { AnimationType } from "../captions/templates/shared/caption-animations";
import { generateRandomId } from "../../utils/generate-random-id";
import { fitText, layoutText } from "../../utils/text/autofit-text";
import {
  resolveLineFit,
  type TextLinePreset,
  type TextPresetRole,
} from "./text-preset-manifest";

// Preset → timeline-item layout. This is the single source of truth for how a
// preset lands on the canvas: the Text panel drops through `buildPresetItems`,
// and the hover preview sizes through `fitPresetLine`, so the ghost matches the
// dropped item. Kept out of the route component so it's importable + testable.

// Resolve one preset line's on-drop size: a `fit` line auto-shrinks (fitText)
// to stay within its line ceiling; a `fixed` line just wraps. Returns the
// resolved fontSize + hugged box, and the autofit constraints (null for fixed).
export function fitPresetLine(
  line: TextLinePreset,
  role: TextPresetRole,
  maxBoxWidth: number,
): {
  fontSize: number;
  width: number;
  height: number;
  autofit: { maxLines: number; minFontSize: number } | null;
} {
  const padding = line.padding ?? 0;
  const wrapWidth = Math.max(1, maxBoxWidth - padding * 2);
  const fit = resolveLineFit(line, role);
  if (fit) {
    const content = fitText({
      text: line.placeholder,
      maxWidth: wrapWidth,
      maxLines: fit.maxLines,
      baseFontSize: line.fontSize,
      minFontSize: fit.minFontSize,
      fontFamily: line.fontFamily,
      fontStyle: line.fontStyle,
      lineHeight: line.lineHeight,
      letterSpacing: line.letterSpacing,
      textTransform: line.textTransform,
    });
    return {
      fontSize: content.fontSize,
      width: content.width + padding * 2,
      height: content.height + padding * 2,
      autofit: { maxLines: fit.maxLines, minFontSize: fit.minFontSize },
    };
  }
  const content = layoutText({
    text: line.placeholder,
    maxWidth: wrapWidth,
    fontFamily: line.fontFamily,
    fontSize: line.fontSize,
    fontStyle: line.fontStyle,
    lineHeight: line.lineHeight,
    letterSpacing: line.letterSpacing,
    textTransform: line.textTransform,
  });
  return {
    fontSize: line.fontSize,
    width: content.width + padding * 2,
    height: content.height + padding * 2,
    autofit: null,
  };
}

// Build the stacked text items for a preset (multi-line presets → one item per
// line). Pure — takes the preset's own line values plus frame context.
export function buildPresetItems(
  lines: TextLinePreset[],
  role: TextPresetRole,
  opts: {
    compositionWidth: number;
    compositionHeight: number;
    currentFrame: number;
    durationInFrames: number;
    animationType: AnimationType;
  },
) {
  const {
    compositionWidth,
    compositionHeight,
    currentFrame,
    durationInFrames,
    animationType,
  } = opts;
  const itemIds: string[] = [];
  const LINE_GAP = Math.round(compositionHeight * 0.012);
  // Every text box maxes out at 80% of the frame width; longer text wraps
  // inside that and the box grows taller. Left/right-aligned lines sit a
  // margin in from the edge.
  const maxBoxWidth = Math.round(compositionWidth * 0.8);
  const sideMargin = Math.round(compositionWidth * 0.1);

  // Each line hugs its (wrapped) content plus its padding — the same model the
  // inspector uses via editAndRelayoutText, so a preset drop and a later edit
  // stay consistent, with equal padding on every side. `fitPresetLine` also
  // auto-shrinks `fit` lines; the hover preview calls the same helper.
  const boxes = lines.map((line) => fitPresetLine(line, role, maxBoxWidth));

  const hasIndependentPositions =
    lines.length > 1 && new Set(lines.map((l) => l.offsetY)).size > 1;

  const totalHeight = boxes.reduce(
    (sum, b, i) => sum + b.height + (i > 0 ? LINE_GAP : 0),
    0,
  );
  const groupTop = Math.round(
    compositionHeight * lines[0].offsetY - totalHeight / 2,
  );

  let currentTop = groupTop;
  const items = lines.map((line, i) => {
    const id = generateRandomId();
    itemIds.push(id);
    const box = boxes[i];

    const top = hasIndependentPositions
      ? Math.round(compositionHeight * line.offsetY - box.height / 2)
      : currentTop;
    if (!hasIndependentPositions) {
      currentTop += box.height + LINE_GAP;
    }

    const left =
      line.align === "center"
        ? Math.round((compositionWidth - box.width) / 2)
        : line.align === "right"
          ? Math.round(compositionWidth - sideMargin - box.width)
          : sideMargin;

    return {
      id,
      type: "text" as const,
      text: line.placeholder,
      color: line.color,
      fontSize: box.fontSize,
      fontFamily: line.fontFamily,
      fontStyle: line.fontStyle,
      align: line.align,
      letterSpacing: line.letterSpacing,
      lineHeight: line.lineHeight,
      top,
      left,
      width: box.width,
      height: box.height,
      maxWidth: maxBoxWidth,
      // `fit` lines carry their autofit constraints so editing the text later
      // re-shrinks/re-grows within the same bounds (baseFontSize is the ceiling
      // to recover when text shortens). `fixed` lines omit these.
      ...(box.autofit
        ? {
            maxLines: box.autofit.maxLines,
            minFontSize: box.autofit.minFontSize,
            baseFontSize: line.fontSize,
          }
        : {}),
      from: currentFrame,
      durationInFrames,
      opacity: 1,
      rotation: line.rotation ?? 0,
      resizeOnEdit: true,
      direction: "ltr" as const,
      isDraggingInTimeline: false,
      backgroundColor: line.backgroundColor,
      backgroundOpacity: line.backgroundOpacity,
      strokeWidth: line.strokeWidth,
      strokeColor: line.strokeColor,
      shadowColor: line.shadowColor,
      shadowOpacity: line.shadowOpacity,
      shadowBlur: line.shadowBlur,
      shadowOffsetX: line.shadowOffsetX,
      shadowOffsetY: line.shadowOffsetY,
      fadeInDurationInSeconds: 0,
      fadeOutDurationInSeconds: 0,
      textTransform: line.textTransform ?? undefined,
      widthFitting: line.widthFitting ?? undefined,
      borderRadius: line.borderRadius ?? 0,
      padding: line.padding ?? 0,
      animationType,
      animationDuration: 250,
      animationEasing: (animationType === "bounce" || animationType === "stamp"
        ? "spring"
        : "ease-out") as "spring" | "ease-out",
    };
  });

  return { items, itemIds };
}
