import React, { useMemo } from "react";
import { AbsoluteFill } from "remotion";
import { measureText } from "@remotion/layout-utils";
import type { TextPresetPreviewLine } from "../text-preset-preview-context";
import { turnFontStyleIntoCss } from "../inspector/controls/font-style-controls/font-style-controls";
import { useLoadFontFromTextItem } from "../utils/text/load-font-from-text-item";
import {
  resolveTextBackground,
  resolveTextShadow,
} from "../utils/text/text-style";

const PADDING = 60;

/** Single text line with font loading */
const PreviewLine: React.FC<{
  line: TextPresetPreviewLine;
  maxWidth: number;
}> = ({ line, maxWidth }) => {
  const fontLoaded = useLoadFontFromTextItem({
    fontFamily: line.fontFamily,
    fontVariant: line.fontStyle.variant,
    fontWeight: line.fontStyle.weight,
    fontInfosDuringRendering: null,
  });

  const bgColor = resolveTextBackground({
    color: line.backgroundColor,
    opacity: line.backgroundOpacity,
  });

  const shadow = resolveTextShadow({
    color: line.shadowColor,
    opacity: line.shadowOpacity,
    blur: line.shadowBlur,
    offsetX: line.shadowOffsetX,
    offsetY: line.shadowOffsetY,
  });

  // Width-fitting: measure each sub-line and size to fill maxWidth
  const fittedLines = useMemo(() => {
    if (!line.widthFitting || !fontLoaded) return null;
    const subLines = line.text.split("\n").filter((l) => l.trim());
    if (subLines.length === 0) return null;
    const REFERENCE = 100;
    const targetWidth = maxWidth * 0.96;
    return subLines.map((text) => {
      try {
        const { width: measured } = measureText({
          text,
          fontSize: REFERENCE,
          fontFamily: line.fontFamily,
          fontWeight: line.fontStyle.weight,
          additionalStyles: {
            fontStyle:
              line.fontStyle.variant === "italic" ? "italic" : "normal",
            display: "inline",
            whiteSpace: "pre",
          },
        });
        const fontSize =
          measured > 0
            ? Math.round((targetWidth / measured) * REFERENCE)
            : line.fontSize;
        return { text, fontSize };
      } catch {
        return { text, fontSize: line.fontSize };
      }
    });
  }, [line, maxWidth, fontLoaded]);

  if (!fontLoaded) return null;

  const hasFill = line.backgroundOpacity > 0;
  const baseStyle: React.CSSProperties = {
    fontFamily: line.fontFamily,
    ...turnFontStyleIntoCss(line.fontStyle),
    color: line.color,
    textAlign: line.align,
    backgroundColor: bgColor,
    borderRadius: line.borderRadius ?? 0,
    padding: line.padding ?? 0,
    boxSizing: "border-box",
    // Single-shadow rule mirrors the real render: on a filled box the shadow
    // is on the box, otherwise on the glyphs.
    textShadow: hasFill ? undefined : shadow,
    boxShadow: hasFill ? shadow : undefined,
    transform: line.rotation ? `rotate(${line.rotation}deg)` : undefined,
    WebkitTextStroke: line.strokeWidth
      ? `${line.strokeWidth}px ${line.strokeColor}`
      : "0",
    paintOrder: "stroke",
    textTransform: line.textTransform ?? undefined,
  };

  if (fittedLines) {
    return (
      <div style={{ width: maxWidth }}>
        {fittedLines.map((fl, j) => (
          <div
            key={j}
            style={{
              ...baseStyle,
              fontSize: fl.fontSize,
              lineHeight: String(line.lineHeight),
              whiteSpace: "nowrap",
            }}
          >
            {fl.text}
          </div>
        ))}
      </div>
    );
  }

  return (
    <div
      style={{
        ...baseStyle,
        fontSize: line.fontSize,
        lineHeight: String(line.lineHeight),
        letterSpacing: `${line.letterSpacing}px`,
        maxWidth,
        whiteSpace: "pre-wrap",
        wordWrap: "break-word",
      }}
    >
      {line.text}
    </div>
  );
};

export const TextPresetPreviewOverlay: React.FC<{
  lines: TextPresetPreviewLine[];
  compositionWidth: number;
  compositionHeight: number;
}> = ({ lines, compositionWidth, compositionHeight }) => {
  const maxWidth = compositionWidth - PADDING * 2;
  const hasIndependentPositions =
    lines.length > 1 && new Set(lines.map((l) => l.offsetY)).size > 1;

  if (hasIndependentPositions) {
    // Each line positioned independently
    return (
      <AbsoluteFill style={{ pointerEvents: "none" }}>
        {lines.map((line, i) => {
          const lineAlign = line.align ?? "center";
          const isSmallLine = !line.widthFitting;
          const lineWidth = isSmallLine ? maxWidth * 0.6 : maxWidth;
          const left =
            lineAlign === "center"
              ? (compositionWidth - lineWidth) / 2
              : lineAlign === "right"
                ? PADDING + maxWidth - lineWidth
                : PADDING;
          return (
            <div
              key={i}
              style={{
                position: "absolute",
                left,
                top: `${line.offsetY * 100}%`,
                width: lineWidth,
                transform: "translateY(-50%)",
              }}
            >
              <PreviewLine line={line} maxWidth={lineWidth} />
            </div>
          );
        })}
      </AbsoluteFill>
    );
  }

  // Stacked layout
  const offsetY = lines[0]?.offsetY ?? 0.45;
  // Position by HEIGHT in px — a percentage padding-top resolves against the
  // container's *width*, which would drop a lower-third (0.84) into the middle.
  const topPx = offsetY * compositionHeight;
  const align = lines[0]?.align ?? "center";
  const justifyContent =
    align === "center"
      ? "center"
      : align === "right"
        ? "flex-end"
        : "flex-start";

  return (
    <AbsoluteFill
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: justifyContent,
        justifyContent: "flex-start",
        paddingLeft: PADDING,
        paddingRight: PADDING,
        paddingTop: topPx,
        pointerEvents: "none",
      }}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: justifyContent,
          gap: 8,
          transform: "translateY(-50%)",
        }}
      >
        {lines.map((line, i) => (
          <PreviewLine key={i} line={line} maxWidth={maxWidth} />
        ))}
      </div>
    </AbsoluteFill>
  );
};
