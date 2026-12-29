import { generateRandomId } from "../../utils/generate-random-id";
import { EditorState } from "../types";
import { changeItem } from "./change-item";
import { splitItem } from "./split-item";

/**
 * Cuts the given clips at `frame` and leaves the right-hand pieces selected.
 * Linked clips stay linked on each side of the cut: the pieces after it get a
 * link of their own, or all four halves would move as one.
 */
export const splitItemsAtFrame = ({
  state,
  ids,
  frame,
}: {
  state: EditorState;
  ids: string[];
  frame: number;
}): EditorState => {
  let next = state;
  const rightIds: string[] = [];
  const rightLinkOf = new Map<string, string>();

  for (const id of ids) {
    const before = next.undoableState.items[id];
    const after = splitItem({ state: next, idToSplit: id, framePosition: frame });
    if (!before || after === next) {
      continue;
    }

    const rightId = after.selectedItems[0];
    rightIds.push(rightId);
    next = after;

    if (before.linkId) {
      if (!rightLinkOf.has(before.linkId)) {
        rightLinkOf.set(before.linkId, generateRandomId());
      }
    }
  }

  if (rightIds.length === 0) {
    return state;
  }

  // Everything of a cut group that now sits after the cut goes with the right-hand pieces.
  for (const item of Object.values(next.undoableState.items)) {
    const rightLink = item.linkId ? rightLinkOf.get(item.linkId) : undefined;
    if (rightLink && item.from >= frame) {
      next = changeItem(next, item.id, (prev) => ({
        ...prev,
        linkId: rightLink,
      }));
    }
  }

  return { ...next, selectedItems: rightIds };
};
