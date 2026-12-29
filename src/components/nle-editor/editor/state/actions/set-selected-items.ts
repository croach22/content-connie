import { EditorState } from "../types";
import { withLinkedItems } from "../../utils/selection-utils";
import { resetItemCropToNonNegative } from "./item-cropping";

const isSameItems = (items1: string[], items2: string[]): boolean => {
  if (items1.length !== items2.length) {
    return false;
  }

  for (const item of items1) {
    if (!items2.includes(item)) {
      return false;
    }
  }

  return true;
};

export const setSelectedItems = (
  state: EditorState,
  requestedItems: string[],
): EditorState => {
  // Lined-up picture and sound come along (marquee, context menu, paste),
  // unless linked selection is switched off.
  const selectedItems = state.isLinkedSelectionEnabled
    ? withLinkedItems(requestedItems, state.undoableState.items)
    : requestedItems;
  const isSame = isSameItems(state.selectedItems, selectedItems);

  if (isSame) {
    return state;
  }

  // https://www.remotion.dev/docs/editor-starter/cropping#negative-crop-values
  const itemWithNonNegativeCrop = resetItemCropToNonNegative(state);

  return {
    ...itemWithNonNegativeCrop,
    selectedItems,
    itemSelectedForCrop: null,
  };
};
