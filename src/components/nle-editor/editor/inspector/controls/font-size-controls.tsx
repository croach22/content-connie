import { useCallback } from "react";
import { FontSizeIcon } from "../../icons/font-size";
import { DEFAULT_FONT_SIZE } from "../../items/text/create-text-item";
import { editAndRelayoutText } from "../../state/actions/edit-and-relayout-text";
import { relayoutCaptions } from "../../state/actions/relayout-captions";
import { useMultiItemChange } from "../../utils/use-multi-item-change";
import { InspectorField } from "../components/inspector-field";
import { NumberControl, NumberControlUpdateHandler } from "./number-controls";

export const FontSizeControls: React.FC<{
  fontSize: number;
  itemId?: string;
  itemIds?: string[];
  itemType: "text" | "captions";
}> = ({ fontSize, itemId, itemIds, itemType }) => {
  const changeItems = useMultiItemChange(itemId, itemIds);

  const onFontSizeChange: NumberControlUpdateHandler = useCallback(
    ({ num }) => {
      const validFontSize = Math.max(
        1,
        Math.min(500, isNaN(num) ? DEFAULT_FONT_SIZE : num),
      );

      changeItems((i) => {
        if (i.type === "text") {
          // Setting a font size explicitly returns the item to hug-to-content
          // mode: clear any manual corner-drag/scale state (scaleBaseWidth +
          // resizeOnEdit:false) so the box re-hugs the text at the new size.
          return editAndRelayoutText(i, () => ({
            ...i,
            fontSize: validFontSize,
            resizeOnEdit: true,
            scaleBaseWidth: undefined,
          }));
        }

        if (i.type === "captions") {
          if (i.fontSize === validFontSize) {
            return i;
          }

          const newItem = {
            ...i,
            fontSize: validFontSize,
          };

          return relayoutCaptions(newItem);
        }

        throw new Error(
          "Font size can only be changed for text and captions items",
        );
      });
    },
    [changeItems],
  );

  return (
    <InspectorField label={itemType === "text" ? "Size" : "Max size"}>
      <NumberControl
        label={<FontSizeIcon className="size-3" />}
        setValue={onFontSizeChange}
        value={fontSize}
        min={1}
        max={500}
        step={1}
        accessibilityLabel="Font size"
      />
    </InspectorField>
  );
};
