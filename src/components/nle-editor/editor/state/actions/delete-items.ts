import { removeEmptyTracks } from "../../utils/remove-empty-tracks";
import {
  getMainTrackIndex,
  ripplePrimaryTrack,
} from "../../utils/magnetic-timeline";
import { isVoiceoverTrack } from "../../voiceover/voiceover-track-utils";
import { getOrphanedAssetIds } from "../get-orphaned-asset";
import { EditorState, UndoableState } from "../types";
import { setSelectedItems } from "./set-selected-items";

export const deleteItems = (state: EditorState, idsToDelete: string[]) => {
  const tracks = state.undoableState.tracks;
  const mainTrackIndex = getMainTrackIndex(tracks);
  const mainTrack = tracks[mainTrackIndex] ?? null;
  const items = state.undoableState.items;

  const idsToDeleteSet = new Set(idsToDelete);
  const adjustments: Record<
    string,
    { from: number; durationInFrames: number }
  > = {};

  // Delete linked items on other tracks that overlap with main track deletions
  if (mainTrack) {
    const mainItems = mainTrack.items
      .map((id) => items[id])
      .filter((i): i is NonNullable<(typeof items)[string]> => Boolean(i));

    const mainDeletions = new Set(
      idsToDelete.filter((id) => mainTrack.items.includes(id)),
    );

    const getOverlapInfo = (
      layerItem: NonNullable<(typeof items)[string]>,
      mainItem: NonNullable<(typeof items)[string]>,
    ) => {
      const layerStart = layerItem.from;
      const layerEnd = layerItem.from + layerItem.durationInFrames;
      const mainStart = mainItem.from;
      const mainEnd = mainItem.from + mainItem.durationInFrames;
      return layerStart < mainEnd && layerEnd > mainStart;
    };

    tracks.forEach((track, idx) => {
      if (idx === mainTrackIndex) {
        return;
      }
      // Voiceover clips should not be cascade-deleted when main track items are removed
      if (isVoiceoverTrack(track)) {
        return;
      }
      track.items.forEach((otherId) => {
        if (idsToDeleteSet.has(otherId)) {
          return;
        }
        const otherItem = items[otherId];
        if (!otherItem) {
          return;
        }

        const overlappingMain = mainItems.filter((mainItem) =>
          getOverlapInfo(otherItem, mainItem),
        );

        if (overlappingMain.length === 0) {
          return;
        }

        const overlappingDeleted = overlappingMain.filter((mi) =>
          mainDeletions.has(mi.id),
        );

        if (overlappingDeleted.length === 0) {
          return;
        }

        const overlappingSurviving = overlappingMain.filter(
          (mi) => !mainDeletions.has(mi.id),
        );

        if (overlappingSurviving.length === 0) {
          idsToDeleteSet.add(otherId);
          return;
        }

        // Only trim when the deleted clip is the leftmost or rightmost overlap
        const leftmost = overlappingMain.reduce((acc, cur) =>
          cur.from < acc.from ? cur : acc,
        );
        const rightmost = overlappingMain.reduce((acc, cur) =>
          cur.from + cur.durationInFrames > acc.from + acc.durationInFrames
            ? cur
            : acc,
        );

        let newFrom = otherItem.from;
        let newEnd = otherItem.from + otherItem.durationInFrames;

        const earliestSurvivorStart = Math.min(
          ...overlappingSurviving.map((m) => m.from),
        );
        const latestSurvivorEnd = Math.max(
          ...overlappingSurviving.map((m) => m.from + m.durationInFrames),
        );

        if (mainDeletions.has(leftmost.id) && otherItem.from >= leftmost.from) {
          newFrom = Math.max(newFrom, earliestSurvivorStart);
        }

        if (
          mainDeletions.has(rightmost.id) &&
          newEnd <= rightmost.from + rightmost.durationInFrames
        ) {
          newEnd = Math.min(newEnd, latestSurvivorEnd);
        }

        // Deleted clips with survivors on both sides of this item are rippled out
        // from under it, so it loses their length too; otherwise it keeps its
        // length, overlaps the next item once that moves left, and gets bumped to
        // another track.
        for (const deleted of overlappingDeleted) {
          if (deleted.id === leftmost.id || deleted.id === rightmost.id) {
            continue;
          }
          newEnd -= deleted.durationInFrames;
        }

        if (newEnd <= newFrom) {
          idsToDeleteSet.add(otherId);
          return;
        }

        if (
          newFrom !== otherItem.from ||
          newEnd !== otherItem.from + otherItem.durationInFrames
        ) {
          adjustments[otherId] = {
            from: Math.round(newFrom),
            durationInFrames: Math.round(newEnd - newFrom),
          };
        }
      });
    });
  }

  const newTracks = state.undoableState.tracks.map((track) => {
    const items = track.items.filter((itemId) => {
      if (idsToDeleteSet.has(itemId)) {
        return false;
      }

      return true;
    });

    // Don't create a new object if no items were deleted
    if (items.length === track.items.length) {
      return track;
    }

    return {
      ...track,
      items: items,
    };
  });

  const updatedItems = { ...state.undoableState.items };
  Object.entries(adjustments).forEach(([id, update]) => {
    const existing = updatedItems[id];
    if (!existing) {
      return;
    }
    updatedItems[id] = {
      ...existing,
      from: update.from,
      durationInFrames: update.durationInFrames,
    };
  });

  const hasMainTrackDeletion = mainTrack
    ? newTracks[mainTrackIndex].items.length < mainTrack.items.length
    : false;

  const newState: UndoableState = {
    ...state.undoableState,
    tracks: newTracks,
    items: updatedItems,
    assets: {
      ...state.undoableState.assets,
    },
  };

  for (const id of idsToDeleteSet) {
    delete newState.items[id];
  }

  const orphanedAssetIds = getOrphanedAssetIds({
    items: newState.items,
    assets: newState.assets,
  });

  for (const assetId of orphanedAssetIds) {
    delete newState.assets[assetId.id];
    const asset = state.undoableState.assets[assetId.id];
    if (!asset) {
      throw new Error("Asset not found");
    }

    const exists = state.undoableState.deletedAssets.find(
      (deletedAsset) => deletedAsset.assetId === assetId.id,
    );
    if (exists) {
      continue;
    }

    newState.deletedAssets.push({
      assetId: assetId.id,
      remoteUrl: asset.remoteUrl,
      remoteFileKey: asset.remoteFileKey,
      statusAtDeletion: state.assetStatus[assetId.id],
    });
  }

  const newSelectedItems = state.selectedItems.filter(
    (id) => !idsToDeleteSet.has(id),
  );

  if (hasMainTrackDeletion) {
    const withRipple = ripplePrimaryTrack({
      state: {
        ...state,
        undoableState: newState,
      },
      primaryTrackIndex: mainTrackIndex,
    });

    // Clean up empty tracks left behind after ripple/collision resolution
    const withCleanTracks: EditorState = {
      ...withRipple,
      undoableState: {
        ...withRipple.undoableState,
        tracks: removeEmptyTracks(withRipple.undoableState.tracks),
      },
    };

    return setSelectedItems(withCleanTracks, newSelectedItems);
  }

  return setSelectedItems(
    {
      ...state,
      undoableState: {
        ...newState,
        tracks: removeEmptyTracks(newState.tracks),
      },
    },
    newSelectedItems,
  );
};
