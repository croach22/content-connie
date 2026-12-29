import { measureText } from "@remotion/layout-utils";
import { EditorStarterItem } from "../../items/item-type";
import { TextItem } from "../../items/text/text-item-type";
import { editAndRelayoutText } from "./edit-and-relayout-text";

/** For width-fitting items: recalculate height from fitted line sizes */
function recalcWidthFittingHeight(item: TextItem, newText: string): number {
  const REFERENCE = 100;
  const targetWidth = item.width * 0.96;
  const lines = newText.split("\n").filter((l) => l.trim().length > 0);
  if (lines.length === 0) return item.height;
  let totalHeight = 0;
  for (const line of lines) {
    const displayText =
      item.textTransform === "uppercase" ? line.toUpperCase() : line;
    try {
      const { width: measured } = measureText({
        text: displayText,
        fontSize: REFERENCE,
        fontFamily: item.fontFamily,
        fontWeight: item.fontStyle.weight,
        additionalStyles: {
          fontStyle: item.fontStyle.variant === "italic" ? "italic" : "normal",
          display: "inline",
          whiteSpace: "pre",
        },
      });
      const fittedSize =
        measured > 0
          ? Math.round((targetWidth / measured) * REFERENCE)
          : item.fontSize;
      totalHeight += fittedSize * item.lineHeight;
    } catch {
      totalHeight += item.fontSize * item.lineHeight;
    }
  }
  return Math.round(totalHeight);
}

export const editTextAction = ({
  item,
  editText,
}: {
  item: EditorStarterItem;
  editText: string;
}): TextItem => {
  if (item.type !== "text") {
    throw new Error("Item is not a text item");
  }

  if (!item.resizeOnEdit) {
    const textItem = item as TextItem;
    // Width-fitting: keep width fixed, recalculate height from content
    if (textItem.widthFitting) {
      const newHeight = recalcWidthFittingHeight(textItem, editText);
      return {
        ...textItem,
        text: editText,
        height: newHeight,
      };
    }
    return {
      ...textItem,
      text: editText,
    };
  }

  return editAndRelayoutText(item, () => {
    return {
      ...item,
      text: editText,
    };
  });
};
