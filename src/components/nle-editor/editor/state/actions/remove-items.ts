import { getOrphanedAssetIds } from "../get-orphaned-asset";
import { EditorState } from "../types";
import { setSelectedItems } from "./set-selected-items";

/**
 * Takes clips out and nothing else: no ripple, nothing removed from under them.
 * Every delete and ripple path ends here so unused assets are dropped in one place.
 */
export const removeItems = (state: EditorState, ids: string[]): EditorState => {
  const gone = new Set(ids.filter((id) => state.undoableState.items[id]));
  if (gone.size === 0) {
    return state;
  }

  const tracks = state.undoableState.tracks.map((track) =>
    track.items.some((id) => gone.has(id))
      ? { ...track, items: track.items.filter((id) => !gone.has(id)) }
      : track,
  );

  const items = { ...state.undoableState.items };
  for (const id of gone) {
    delete items[id];
  }

  const assets = { ...state.undoableState.assets };
  const deletedAssets = [...state.undoableState.deletedAssets];
  for (const asset of getOrphanedAssetIds({ items, assets })) {
    delete assets[asset.id];
    if (deletedAssets.some((deleted) => deleted.assetId === asset.id)) {
      continue;
    }
    deletedAssets.push({
      assetId: asset.id,
      remoteUrl: asset.remoteUrl,
      remoteFileKey: asset.remoteFileKey,
      statusAtDeletion: state.assetStatus[asset.id],
    });
  }

  return setSelectedItems(
    {
      ...state,
      undoableState: {
        ...state.undoableState,
        tracks,
        items,
        assets,
        deletedAssets,
      },
    },
    state.selectedItems.filter((id) => !gone.has(id)),
  );
};
