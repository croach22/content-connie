/**
 * Shared edge treatment for timeline items, used by the item and its drag preview so they never disagree.
 * On Paper, pieces are rounded tiles; a white ring outside each one reads as a gap where two clips touch.
 */

export const TIMELINE_ITEM_BORDER_WIDTH = 1;
export const TIMELINE_ITEM_BORDER_RADIUS = 7;

export const TIMELINE_ITEM_BORDER_COLOR = "rgba(0, 0, 0, 0.06)";

export const TIMELINE_ITEM_SEPARATOR_SHADOW = "0 0 0 1.5px #ffffff";

export const TIMELINE_ITEM_SELECTED_SHADOW = [
  TIMELINE_ITEM_SEPARATOR_SHADOW,
  "0 0 0 3px rgb(74, 79, 228)",
].join(", ");
