import { EditorStarterItem } from "../../items/item-type";
import { findSpaceForItem } from "../../utils/find-space-for-item";
import { generateRandomId } from "../../utils/generate-random-id";
import { withFreshLinkIds } from "../../utils/linking";
import { EditorState } from "../types";
import { addItemInSpace } from "./add-item";

export const duplicateItems = (
  state: EditorState,
  itemIds: string[],
): EditorState => {
  const ids = new Array(itemIds.length).fill(0).map(() => generateRandomId());

  let newTracks = [...state.undoableState.tracks];
  const newItems = { ...state.undoableState.items };
  const copies = withFreshLinkIds(
    itemIds.map((itemId) => state.undoableState.items[itemId]),
  );

  for (let i = 0; i < itemIds.length; i++) {
    const itemId = itemIds[i];
    const trackIndex = state.undoableState.tracks.findIndex((track) =>
      track.items.includes(itemId),
    );

    const duplicatedItem: EditorStarterItem = {
      ...copies[i],
      id: ids[i],
    };

    const space = findSpaceForItem({
      durationInFrames: duplicatedItem.durationInFrames,
      startAt: duplicatedItem.from,
      tracks: newTracks,
      startPosition: { type: "directly-above", trackIndex },
      stopOnFirstFound: false,
      items: newItems,
    });

    newTracks = addItemInSpace({
      tracks: newTracks,
      item: duplicatedItem,
      space,
    });
    newItems[duplicatedItem.id] = duplicatedItem;
  }

  return {
    ...state,
    undoableState: {
      ...state.undoableState,
      tracks: newTracks,
      items: newItems,
    },
    selectedItems: ids,
  };
};
