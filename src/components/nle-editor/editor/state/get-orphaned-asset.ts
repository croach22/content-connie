import { EditorStarterAsset } from "../assets/assets";
import { getAssetFromItem } from "../assets/utils";
import { EditorState } from "./types";

export const getOrphanedAssetIds = ({
  assets,
  items,
}: {
  items: EditorState["undoableState"]["items"];
  assets: EditorState["undoableState"]["assets"];
}): EditorStarterAsset[] => {
  const usedAssets = new Set<string>();

  const itemIds = Object.keys(items);
  const assetIds = Object.keys(assets);

  for (const itemId of itemIds) {
    const item = items[itemId];
    const asset = getAssetFromItem({ item, assets });

    if (asset) {
      usedAssets.add(asset.id);
    }

    // A multicam take renders whichever camera is live and plays its recorder,
    // so every camera in the link and the recorder are in use, not just the
    // live angle — else a delete anywhere strips the idle cameras' assets.
    if (item.type === "video" && item.multicam) {
      for (const camera of item.multicam.cameras) {
        usedAssets.add(camera.assetId);
      }
      if (item.multicam.audio) {
        usedAssets.add(item.multicam.audio.assetId);
      }
    }
  }

  const orphanedAssets: EditorStarterAsset[] = [];
  for (const assetId of assetIds) {
    if (!usedAssets.has(assetId)) {
      orphanedAssets.push(assets[assetId]);
    }
  }

  return orphanedAssets;
};
