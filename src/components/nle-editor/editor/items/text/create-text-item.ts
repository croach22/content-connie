import { generateRandomId } from "../../utils/generate-random-id";
import { fitText } from "../../utils/text/autofit-text";
import { loadFontFromTextItem } from "../../utils/text/load-font-from-text-item";
import { getTextDimensions } from "../../utils/text/measure-text";
import { stringSeemsRightToLeft } from "../../utils/text/right-to-left";
import { EditorStarterItem } from "../item-type";
import { FontStyle } from "./text-item-type";
import { DEFAULT_TEXT_ROLE, TEXT_ROLES, TextRole } from "./text-roles";

const TEXT_DURATION_IN_FRAMES = 100;
export const DEFAULT_FONT_SIZE = 80;

export const createTextItem = async ({
  xOnCanvas,
  yOnCanvas,
  from,
  text,
  align,
  compositionWidth,
  compositionHeight,
  role,
}: {
  xOnCanvas: number;
  yOnCanvas: number;
  from: number;
  text: string;
  align: "left" | "center";
  // When frame dimensions are supplied, the item is sized frame-relative to its
  // role and autofit to the text. Omitted → legacy fixed-size behavior.
  compositionWidth?: number;
  compositionHeight?: number;
  role?: TextRole;
}): Promise<EditorStarterItem> => {
  const id = generateRandomId();
  const defaultFontFamily = "Roboto";
  await loadFontFromTextItem({
    fontFamily: defaultFontFamily,
    fontVariant: "normal",
    fontWeight: "400",
    fontInfosDuringRendering: null,
  });

  const defaultLineHeight = 1.2;
  const defaultLetterSpacing = 0;

  const fontStyle: FontStyle = {
    variant: "normal",
    weight: "400",
  };

  // Frame-relative autofit when we know the frame; else legacy fixed size.
  const useAutofit =
    compositionWidth !== undefined && compositionHeight !== undefined;
  const cfg = TEXT_ROLES[role ?? DEFAULT_TEXT_ROLE];

  const autofitConstraints = useAutofit
    ? {
        maxWidth: Math.round(cfg.maxWidthW * compositionWidth),
        maxLines: cfg.maxLines,
        minFontSize: Math.round(cfg.floorH * compositionHeight),
        baseFontSize: Math.round(cfg.baseSizeH * compositionHeight),
      }
    : null;

  const sizing = autofitConstraints
    ? (() => {
        const fit = fitText({
          text,
          maxWidth: autofitConstraints.maxWidth,
          maxLines: autofitConstraints.maxLines,
          baseFontSize: autofitConstraints.baseFontSize,
          minFontSize: autofitConstraints.minFontSize,
          fontFamily: defaultFontFamily,
          fontStyle,
          lineHeight: defaultLineHeight,
          letterSpacing: defaultLetterSpacing,
        });
        return { fontSize: fit.fontSize, width: fit.width, height: fit.height };
      })()
    : (() => {
        const d = getTextDimensions({
          text,
          fontFamily: defaultFontFamily,
          fontSize: DEFAULT_FONT_SIZE,
          lineHeight: defaultLineHeight,
          letterSpacing: defaultLetterSpacing,
          fontStyle,
        });
        return {
          fontSize: DEFAULT_FONT_SIZE,
          width: d.width,
          height: d.height,
        };
      })();

  const top = Math.round(yOnCanvas - sizing.height / 2);
  const left =
    align === "center"
      ? Math.round(xOnCanvas - sizing.width / 2)
      : Math.round(xOnCanvas);

  return {
    id,
    durationInFrames: TEXT_DURATION_IN_FRAMES,
    from,
    type: "text",
    text,
    color: "#ffffff",
    backgroundColor: "#000000",
    backgroundOpacity: 0,
    top,
    left,
    width: sizing.width,
    height: sizing.height,
    align: align,
    opacity: 1,
    rotation: 0,
    fontFamily: defaultFontFamily,
    fontSize: sizing.fontSize,
    lineHeight: defaultLineHeight,
    letterSpacing: defaultLetterSpacing,
    resizeOnEdit: true,
    ...(autofitConstraints
      ? {
          maxWidth: autofitConstraints.maxWidth,
          maxLines: autofitConstraints.maxLines,
          minFontSize: autofitConstraints.minFontSize,
          // Grow-back ceiling: carry the role's base size so a later text edit
          // recovers up to it. Without it, edit-and-relayout falls back to the
          // already-shrunk fontSize and can never grow back.
          baseFontSize: autofitConstraints.baseFontSize,
        }
      : {}),
    direction: stringSeemsRightToLeft(text) ? "rtl" : "ltr",
    fontStyle,
    isDraggingInTimeline: false,
    strokeWidth: 0,
    strokeColor: "#000000",
    shadowColor: "#000000",
    shadowOpacity: 0,
    shadowBlur: 0,
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    fadeInDurationInSeconds: 0,
    fadeOutDurationInSeconds: 0,
  };
};
