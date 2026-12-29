import { TikTokPage } from "@remotion/captions";
import { fitTextOnNLines } from "@remotion/layout-utils";
import React from "react";
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";
import { turnFontStyleIntoCss } from "../../inspector/controls/font-style-controls/font-style-controls";
import {
  resolveTextBackground,
  resolveTextShadow,
} from "../../utils/text/text-style";
import { FontStyle, TextAlign, TextDirection } from "../text/text-item-type";

export const CaptionPage: React.FC<{
  page: TikTokPage;
  captionWidth: number;
  fontFamily: string;
  fontStyle: FontStyle;
  lineHeight: number;
  letterSpacing: number;
  color: string;
  backgroundColor: string;
  backgroundOpacity: number;
  highlightColor: string;
  highlightBackgroundColor: string;
  direction: TextDirection;
  align: TextAlign;
  fontSize: number;
  maxLines: number;
  shadowColor: string;
  shadowOpacity: number;
  shadowBlur: number;
  shadowOffsetX: number;
  shadowOffsetY: number;
  sequenceStartOffsetMs?: number;
  sequenceEndOffsetMs?: number;
  highlightBackgroundEnabled?: boolean;
}> = ({
  page,
  captionWidth,
  fontFamily,
  fontStyle,
  lineHeight,
  letterSpacing,
  color,
  backgroundColor,
  backgroundOpacity,
  highlightColor,
  highlightBackgroundColor,
  direction,
  align,
  fontSize: desiredFontSize,
  maxLines,
  shadowColor,
  shadowOpacity,
  shadowBlur,
  shadowOffsetX,
  shadowOffsetY,
  sequenceStartOffsetMs = 0,
  sequenceEndOffsetMs = Number.POSITIVE_INFINITY,
  highlightBackgroundEnabled = false,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const timeInMs = (frame / fps) * 1000 + sequenceStartOffsetMs;

  const visibleTokens = React.useMemo(() => {
    return page.tokens.filter((t) => {
      const tokenStartInPageMs = t.fromMs - page.startMs;
      const tokenEndInPageMs = t.toMs - page.startMs;

      return (
        tokenStartInPageMs >= sequenceStartOffsetMs &&
        tokenEndInPageMs <= sequenceEndOffsetMs
      );
    });
  }, [page.startMs, page.tokens, sequenceEndOffsetMs, sequenceStartOffsetMs]);

  const visibleText = visibleTokens.map((t) => t.text).join("");

  const fittedText = fitTextOnNLines({
    fontFamily,
    text: visibleText || " ",
    maxBoxWidth: captionWidth,
    maxLines: maxLines,
    maxFontSize: desiredFontSize,
  });

  const fontSize = Math.min(desiredFontSize, fittedText.fontSize);

  const resolvedBackground = resolveTextBackground({
    color: backgroundColor,
    opacity: backgroundOpacity,
  });

  const resolvedShadow = resolveTextShadow({
    color: shadowColor,
    opacity: shadowOpacity,
    blur: shadowBlur,
    offsetX: shadowOffsetX,
    offsetY: shadowOffsetY,
  });

  const style: React.CSSProperties = React.useMemo(
    () => ({
      fontSize: fontSize,
      color: "white",
      fontFamily,
      height: "100%",
      width: "100%",
      ...turnFontStyleIntoCss(fontStyle),
      lineHeight: String(lineHeight),
      letterSpacing: `${letterSpacing}px`,
      textAlign: align,
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      textShadow: resolvedShadow,
    }),
    [
      fontSize,
      fontFamily,
      fontStyle,
      lineHeight,
      letterSpacing,
      align,
      resolvedShadow,
    ],
  );

  if (visibleTokens.length === 0) {
    return null;
  }

  // Helper: render a token with optional highlight background
  const renderHighlightBgToken = (
    t: (typeof visibleTokens)[0],
    isActive: boolean,
    key: string,
  ) => {
    const tokenColor = isActive ? highlightColor : color;
    const activeWithBg = isActive && highlightBackgroundEnabled;

    if (!activeWithBg) {
      return (
        <span
          key={key}
          style={{
            display: "inline",
            whiteSpace: "pre-wrap",
            color: tokenColor,
          }}
        >
          {t.text}
        </span>
      );
    }

    const leadingWhitespace = t.text.match(/^\s+/)?.[0] ?? "";
    const trailingWhitespace = t.text.match(/\s+$/)?.[0] ?? "";
    const highlightedText = t.text.slice(
      leadingWhitespace.length,
      t.text.length - trailingWhitespace.length,
    );

    if (!highlightedText) {
      return (
        <span
          key={key}
          style={{
            display: "inline",
            whiteSpace: "pre-wrap",
            color: tokenColor,
          }}
        >
          {t.text}
        </span>
      );
    }

    return (
      <span
        key={key}
        style={{ display: "inline", whiteSpace: "pre-wrap", color: tokenColor }}
      >
        {leadingWhitespace}
        <span
          style={{
            backgroundColor: highlightBackgroundColor,
            borderRadius: "0.2em",
            display: "inline-block",
            padding: "0.02em 0.16em 0.06em",
            boxDecorationBreak: "clone",
            WebkitBoxDecorationBreak: "clone",
          }}
        >
          {highlightedText}
        </span>
        {trailingWhitespace}
      </span>
    );
  };

  return (
    <AbsoluteFill>
      <div dir={direction} style={style}>
        <span style={{ backgroundColor: resolvedBackground }}>
          {visibleTokens.map((t) => {
            const startRelativeToSequence = t.fromMs - page.startMs;
            const endRelativeToSequence = t.toMs - page.startMs;

            const active =
              startRelativeToSequence <= timeInMs &&
              endRelativeToSequence > timeInMs;

            return renderHighlightBgToken(t, active, t.fromMs + t.text);
          })}
        </span>
      </div>
    </AbsoluteFill>
  );
};
