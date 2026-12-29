import { CaptionsItem } from "../../items/captions/captions-item-type";

export const relayoutCaptions = (previousItem: CaptionsItem) => {
  const newHeight = Math.round(
    previousItem.fontSize * previousItem.lineHeight * previousItem.maxLines,
  );

  if (newHeight === previousItem.height) {
    return previousItem;
  }

  // Preserve the vertical center as the box grows/shrinks. Without this the box
  // expands downward from a fixed top, so a taller caption appears to drift down
  // (and its center no longer lines up with shorter pages).
  const centerY = previousItem.top + previousItem.height / 2;
  const newTop = Math.round(centerY - newHeight / 2);

  return {
    ...previousItem,
    height: newHeight,
    top: newTop,
  };
};
