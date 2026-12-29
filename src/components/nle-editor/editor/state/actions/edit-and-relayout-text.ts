import { TextItem } from "../../items/text/text-item-type";
import { fitText, layoutText } from "../../utils/text/autofit-text";
import { getTextDimensions } from "../../utils/text/measure-text";

// Relayout a text item so its box always hugs the (wrapped) text with equal
// padding on every side. The text wraps at `maxWidth − 2·padding` (the box
// max width is 80% of the frame), then the stored box is content + 2·padding.
// Because the layer renders with `box-sizing: border-box`, this makes the fill
// stretch to fit the text and keeps top/bottom (and left/right) padding equal.
// The box is anchored horizontally by its alignment and vertically by center,
// so growing text / font / padding expands it symmetrically.
export const editAndRelayoutText = (
  previousItem: TextItem,
  changeFn: () => TextItem,
): TextItem => {
  const newTextItem = changeFn();

  if (newTextItem === previousItem) {
    return previousItem;
  }

  if (!newTextItem.resizeOnEdit) {
    return newTextItem;
  }

  // Autofit lines (dropped from a `fit` preset) re-derive their font size from
  // the stored ceiling on every TEXT edit: long text shrinks toward
  // `minFontSize` to stay within `maxLines`, short text recovers up to
  // `baseFontSize`. We only re-fit when the text changed so a manual font-size
  // tweak in the inspector is respected (that path falls through below and just
  // re-hugs at the chosen size, updating the ceiling).
  const isAutofit =
    newTextItem.maxLines !== undefined && newTextItem.maxWidth !== undefined;
  if (isAutofit && newTextItem.text !== previousItem.text) {
    const prevPadding = newTextItem.padding ?? 0;
    const baseFontSize = newTextItem.baseFontSize ?? newTextItem.fontSize;
    const fit = fitText({
      text: newTextItem.text,
      maxWidth: Math.max(1, (newTextItem.maxWidth ?? 0) - prevPadding * 2),
      maxLines: newTextItem.maxLines ?? 2,
      baseFontSize,
      minFontSize: Math.min(
        newTextItem.minFontSize ?? baseFontSize,
        baseFontSize,
      ),
      fontFamily: newTextItem.fontFamily,
      fontStyle: newTextItem.fontStyle,
      lineHeight: newTextItem.lineHeight,
      letterSpacing: newTextItem.letterSpacing,
      textTransform: newTextItem.textTransform,
    });
    // Scale the box decorations with the fitted font (boxed presets like
    // white-box shrink their fill/rounding too, instead of leaving a chunky
    // frame around small text). Scaling relative to the previous font keeps it
    // self-consistent across successive edits and on grow-back.
    const ratio =
      previousItem.fontSize > 0 ? fit.fontSize / previousItem.fontSize : 1;
    const padding = Math.round(prevPadding * ratio);
    const borderRadius =
      newTextItem.borderRadius !== undefined
        ? Math.round(newTextItem.borderRadius * ratio)
        : newTextItem.borderRadius;
    const width = fit.width + padding * 2;
    const height = fit.height + padding * 2;
    const prevCenterX = previousItem.left + previousItem.width / 2;
    const prevCenterY = previousItem.top + previousItem.height / 2;
    let left: number;
    if (newTextItem.align === "left") {
      left = previousItem.left;
    } else if (newTextItem.align === "right") {
      left = previousItem.left + previousItem.width - width;
    } else {
      left = Math.round(prevCenterX - width / 2);
    }
    const top = Math.round(prevCenterY - height / 2);
    return {
      ...newTextItem,
      fontSize: fit.fontSize,
      baseFontSize,
      padding,
      borderRadius,
      width,
      height,
      left,
      top,
    };
  }

  // A manual font-size edit on an autofit line resets the grow-back ceiling so
  // later text edits fit from the newly chosen size.
  const rebasedItem =
    isAutofit && newTextItem.fontSize !== previousItem.fontSize
      ? { ...newTextItem, baseFontSize: newTextItem.fontSize }
      : newTextItem;

  // Padding and corner radius scale with the font size, so shrinking the text
  // shrinks its box decorations too instead of leaving a disproportionately
  // huge frame. Only rescale when the font size itself changed in this edit — a
  // manual padding edit keeps the font fixed, so its value is respected as-is.
  const fontRatio =
    previousItem.fontSize > 0 &&
    newTextItem.fontSize !== previousItem.fontSize &&
    newTextItem.padding === previousItem.padding &&
    newTextItem.borderRadius === previousItem.borderRadius
      ? newTextItem.fontSize / previousItem.fontSize
      : 1;

  const padding =
    fontRatio !== 1
      ? Math.round((newTextItem.padding ?? 0) * fontRatio)
      : (newTextItem.padding ?? 0);
  const borderRadius =
    fontRatio !== 1 && newTextItem.borderRadius !== undefined
      ? Math.round(newTextItem.borderRadius * fontRatio)
      : newTextItem.borderRadius;

  const content =
    newTextItem.maxWidth !== undefined
      ? layoutText({
          text: newTextItem.text,
          maxWidth: Math.max(1, newTextItem.maxWidth - padding * 2),
          fontFamily: newTextItem.fontFamily,
          fontSize: newTextItem.fontSize,
          fontStyle: newTextItem.fontStyle,
          lineHeight: newTextItem.lineHeight,
          letterSpacing: newTextItem.letterSpacing,
          textTransform: newTextItem.textTransform,
        })
      : getTextDimensions({
          text: newTextItem.text,
          fontFamily: newTextItem.fontFamily,
          fontSize: newTextItem.fontSize,
          lineHeight: newTextItem.lineHeight,
          letterSpacing: newTextItem.letterSpacing,
          fontStyle: newTextItem.fontStyle,
        });

  const width = content.width + padding * 2;
  const height = content.height + padding * 2;

  // Anchor: keep the previous box's center, then respect horizontal alignment
  // so left/right-aligned items keep their anchored edge fixed.
  const prevCenterX = previousItem.left + previousItem.width / 2;
  const prevCenterY = previousItem.top + previousItem.height / 2;

  let left: number;
  if (newTextItem.align === "left") {
    left = previousItem.left;
  } else if (newTextItem.align === "right") {
    left = previousItem.left + previousItem.width - width;
  } else {
    left = Math.round(prevCenterX - width / 2);
  }
  const top = Math.round(prevCenterY - height / 2);

  if (
    newTextItem.width === width &&
    newTextItem.height === height &&
    newTextItem.left === left &&
    newTextItem.top === top &&
    (newTextItem.padding ?? 0) === padding &&
    newTextItem.borderRadius === borderRadius
  ) {
    return rebasedItem;
  }

  return {
    ...rebasedItem,
    padding,
    borderRadius,
    width,
    height,
    left,
    top,
  };
};
