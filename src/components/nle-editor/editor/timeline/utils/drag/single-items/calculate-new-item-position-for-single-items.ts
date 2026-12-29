import { EditorStarterItem } from "../../../../items/item-type";
import { TrackType } from "../../../../state/types";
import { isAudioTrack } from "../../../../tracks/track-kinds";
import {
  DragPreviewState,
  PreviewPosition,
} from "../../../drag-preview-provider";
import { SnapPoint } from "../../snap-points";
import { getNewPositionAfterDrag } from "../calculate-new-item";
import { calculateSingleItemNewPosition } from "../calculate-single-item-new-position";
import { TrackOffsetResult } from "../get-track-offset";
import { computeTrackInsertionInfoforSingleItem } from "./compute-track-insertion-info-for-single-item";

export const calculateNewItemPositionForSingleItem = ({
  draggedItem,
  tracks,
  allItems,
  frameOffset,
  trackOffsetResult: rawTrackOffsetResult,
  snapPoint,
}: {
  draggedItem: PreviewPosition;
  tracks: TrackType[];
  allItems: Record<string, EditorStarterItem>;
  frameOffset: number;
  trackOffsetResult: TrackOffsetResult;
  snapPoint: SnapPoint | null;
}): DragPreviewState | null => {
  // Audio items (voiceover/sounds/music) cannot create new visual tracks or
  // be inserted between visual tracks. When the user drags an audio clip
  // toward a track-creation gesture, we collapse it back to a horizontal-only
  // move on the source track. Movement BETWEEN audio kinds is handled by
  // calculateSingleItemNewPosition's same-group check below.
  const sourceTrack = tracks[draggedItem.trackIndex];
  const isAudioItem = sourceTrack && isAudioTrack(sourceTrack);
  let trackOffsetResult = rawTrackOffsetResult;

  if (
    isAudioItem &&
    (trackOffsetResult.type === "insert-between" ||
      trackOffsetResult.type === "create-at-top" ||
      trackOffsetResult.type === "create-at-bottom")
  ) {
    // Keep on same track, just move horizontally
    const newFrom = Math.max(0, frameOffset + draggedItem.from);
    return {
      positions: [
        {
          id: draggedItem.id,
          trackIndex: draggedItem.trackIndex,
          from: newFrom,
          durationInFrames: draggedItem.durationInFrames,
        },
      ],
      trackInsertions: null,
      itemsBeingDragged: [draggedItem.id],
      snapPoint,
    };
  }

  // Visual items can only create new overlay tracks ABOVE the A-Roll. They
  // can be inserted between existing overlays, but never below A-Roll (the
  // audio block lives there). Clamp out-of-range insertions to "just above
  // A-Roll" so the user always gets a sensible result.
  if (!isAudioItem) {
    const aRollIdx = tracks.findIndex((t) => t.kind === "a-roll");
    if (aRollIdx !== -1) {
      if (
        trackOffsetResult.type === "insert-between" &&
        trackOffsetResult.position > aRollIdx
      ) {
        trackOffsetResult = {
          type: "insert-between",
          position: aRollIdx,
          direction: trackOffsetResult.direction,
        };
      } else if (trackOffsetResult.type === "create-at-bottom") {
        // "Bottom" for a visual item means "right above A-Roll", not below
        // the audio rows.
        trackOffsetResult = {
          type: "insert-between",
          position: aRollIdx,
          direction: "down",
        };
      }
    }
  }

  // Handle track insertion for single items
  if (trackOffsetResult.type === "insert-between") {
    return {
      positions: [
        getNewPositionAfterDrag({
          item: draggedItem,
          frameOffset,
          newTrackIndex: trackOffsetResult.position,
        }),
      ],
      trackInsertions: {
        type: "between",
        trackIndex: trackOffsetResult.position,
        count: 1,
      },
      itemsBeingDragged: [draggedItem.id],
      snapPoint,
    };
  }

  // Handle track creation at edges
  if (trackOffsetResult.type === "create-at-top") {
    return {
      positions: [
        getNewPositionAfterDrag({
          frameOffset,
          item: draggedItem,
          newTrackIndex: 0,
        }),
      ],
      trackInsertions: {
        type: "top",
        count: 1,
      },
      itemsBeingDragged: [draggedItem.id],
      snapPoint,
    };
  }

  if (trackOffsetResult.type === "create-at-bottom") {
    return {
      positions: [
        getNewPositionAfterDrag({
          frameOffset,
          item: draggedItem,
          newTrackIndex: tracks.length,
        }),
      ],
      trackInsertions: {
        type: "bottom",
        count: 1,
      },
      itemsBeingDragged: [draggedItem.id],
      snapPoint,
    };
  }

  if (trackOffsetResult.type === "move") {
    const { targetTrack, trackInsertions } =
      computeTrackInsertionInfoforSingleItem({
        allTracks: tracks,
        startTrack: draggedItem.trackIndex,
        rawTrackOffset: trackOffsetResult.trackOffset,
      });

    // When we are NOT creating new tracks, run the usual collision-resolution logic.
    if (!trackInsertions) {
      const resolved = calculateSingleItemNewPosition({
        durationInFrames: draggedItem.durationInFrames,
        initialFrom: draggedItem.from,
        trackIndex: draggedItem.trackIndex,
        tracks,
        itemId: draggedItem.id,
        items: allItems,
        trackOffsetResult,
        frameOffset,
      });

      if (!resolved) {
        return null;
      }

      return {
        positions: [
          {
            id: draggedItem.id,
            trackIndex: resolved.track,
            from: resolved.from,
            durationInFrames: draggedItem.durationInFrames,
          },
        ],
        trackInsertions: null,
        itemsBeingDragged: [draggedItem.id],
        snapPoint,
      };
    }

    // Audio items should not create new visual tracks — keep horizontal only.
    if (isAudioItem) {
      const newFrom = Math.max(0, frameOffset + draggedItem.from);
      return {
        positions: [
          {
            id: draggedItem.id,
            trackIndex: draggedItem.trackIndex,
            from: newFrom,
            durationInFrames: draggedItem.durationInFrames,
          },
        ],
        trackInsertions: null,
        itemsBeingDragged: [draggedItem.id],
        snapPoint,
      };
    }

    // If new track(s) will be inserted we can skip collision checking because the fresh track is empty.
    return {
      positions: [
        getNewPositionAfterDrag({
          frameOffset,
          item: draggedItem,
          newTrackIndex: targetTrack,
        }),
      ],
      trackInsertions: trackInsertions,
      itemsBeingDragged: [draggedItem.id],
      snapPoint,
    };
  }

  throw new Error(
    `Unexpected trackOffsetResult: ${JSON.stringify(trackOffsetResult satisfies never)}`,
  );
};
