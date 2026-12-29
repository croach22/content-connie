import { DEFAULT_TIMELINE_SNAPPING_THRESHOLD_PIXELS } from "../../../constants";
import { EditorStarterItem } from "../../../items/item-type";
import { EditorState, TrackType } from "../../../state/types";
import { isAudioTrack } from "../../../tracks/track-kinds";
import { DragPreviewState, PreviewPosition } from "../../drag-preview-provider";
import type { ItemEdge, SnapPoint } from "../snap-points";
import { findBestSnapForMultipleEdges } from "../snap-points";
import { getTrackOffset, TrackOffsetResult } from "./get-track-offset";
import { calculateNewItemPositionForMultipleItems } from "./multiple-items/calculate-new-item-position-for-multiple-items";
import {
  getMakesSenseToInsertTrackAtBottom,
  getMakesSenseToInsertTrackAtTop,
} from "./should-insert-track";
import { calculateNewItemPositionForSingleItem } from "./single-items/calculate-new-item-position-for-single-items";

// Calculate frame offset based on horizontal drag distance.
const getFrameOffset = ({
  offsetX,
  timelineWidth,
  visibleFrames,
}: {
  offsetX: number;
  timelineWidth: number;
  visibleFrames: number;
}) => Math.round((offsetX / timelineWidth) * visibleFrames);

export const calculateNewItemPositions = ({
  clickedItemId,
  draggedItems,
  draggedItemIds,
  timelineWidth,
  offsetX,
  offsetY,
  cursorFrame,
  tracks,
  visibleFrames,
  allItems,
  state,
  setSnappedPositions,
  snapPoints,
  allowBottomInsertion = false,
  followerIds = [],
}: {
  clickedItemId: string;
  draggedItems: Array<PreviewPosition>;
  draggedItemIds: string[];
  timelineWidth: number;
  visibleFrames: number;
  offsetX: number;
  offsetY: number;
  cursorFrame?: number | null;
  tracks: TrackType[];
  allItems: Record<string, EditorStarterItem>;
  state: EditorState;
  setSnappedPositions:
    | null
    | ((positions: Record<string, number> | null) => void);
  snapPoints: SnapPoint[];
  allowBottomInsertion?: boolean;
  /** Dragged clips that only ride along (Linkage): same rows, same shift in time. */
  followerIds?: string[];
}): DragPreviewState | null => {
  const clickedItem = draggedItems.find((item) => item.id === clickedItemId);
  if (!clickedItem) {
    throw new Error("Reference item not found");
  }

  // Picture and sound cannot swap rows. In a mixed drag only the grabbed
  // clip's side changes rows; the other side keeps its rows and the same timing.
  const isOnAudioRow = (item: PreviewPosition) => {
    const track = tracks[item.trackIndex];
    return track ? isAudioTrack(track) : false;
  };
  const grabbedSound = isOnAudioRow(clickedItem);
  const leads = (item: PreviewPosition) =>
    isOnAudioRow(item) === grabbedSound && !followerIds.includes(item.id);
  const lead = draggedItems.filter(leads);
  const follow = draggedItems.filter((item) => !leads(item));
  const leadIds = lead.map((item) => item.id);

  const makesSenseToInsertTrackAtTop = getMakesSenseToInsertTrackAtTop({
    tracks,
    itemsBeingDragged: leadIds,
  });
  const makesSenseToInsertTrackAtBottom = allowBottomInsertion
    ? true
    : getMakesSenseToInsertTrackAtBottom({
        tracks,
      });

  // The dragged clips move as one block, so the block stops when its first
  // clip reaches the start instead of the clips piling up there.
  const earliestFrom = Math.min(...draggedItems.map((item) => item.from));
  const keepBlockOnTimeline = (offset: number) =>
    Math.max(offset, -earliestFrom);

  let frameOffset = keepBlockOnTimeline(
    typeof cursorFrame === "number"
      ? cursorFrame - clickedItem.from
      : getFrameOffset({ offsetX, timelineWidth, visibleFrames }),
  );
  let snapPoint: SnapPoint | null = null;

  // Apply snapping if enabled
  if (state && state.isSnappingEnabled === true && draggedItems.length > 0) {
    // Collect all edges from dragged items (both left and right)
    const itemEdges: ItemEdge[] = [];
    for (const item of draggedItems) {
      itemEdges.push({
        frame: item.from + frameOffset,
        type: "left",
        itemId: item.id,
      });
      itemEdges.push({
        frame: item.from + item.durationInFrames + frameOffset,
        type: "right",
        itemId: item.id,
      });
    }

    // Find the best snap from all edges
    const { snapOffset, activeSnapPoint } = findBestSnapForMultipleEdges({
      itemEdges,
      snapPoints,
      pixelThreshold: DEFAULT_TIMELINE_SNAPPING_THRESHOLD_PIXELS,
      timelineWidth,
      visibleFrames,
      isSnappingEnabled: state.isSnappingEnabled,
    });
    snapPoint = activeSnapPoint;

    // Pass snapped positions for each item
    if (setSnappedPositions) {
      if (snapOffset !== null) {
        const snappedPositions: Record<string, number> = {};
        for (const item of draggedItems) {
          snappedPositions[item.id] = item.from + frameOffset + snapOffset;
        }
        setSnappedPositions(snappedPositions);
      } else {
        setSnappedPositions(null);
      }
    }

    // Apply snap offset to frame offset
    if (snapOffset !== null) {
      frameOffset = keepBlockOnTimeline(frameOffset + snapOffset);
    }
  } else {
    // Clear snapped positions when snapping is disabled
    if (setSnappedPositions) {
      setSnappedPositions(null);
    }
  }

  const isMultiItemDrag = lead.length > 1;

  const dragDirection = offsetY < 0 ? "up" : offsetY > 0 ? "down" : "none";
  // branching to support https://github.com/remotion-dev/editor-starter/issues/368
  // here we use the top or bottom item as the anchor point for the drag for the groups,
  // depending on the drag direction
  const sourceTrackIndex = isMultiItemDrag
    ? dragDirection === "up"
      ? Math.max(...lead.map((item) => item.trackIndex)) // bottom-most item for upward drags
      : Math.min(...lead.map((item) => item.trackIndex)) // top-most item for downward drags
    : clickedItem.trackIndex;

  let trackOffsetResult: TrackOffsetResult = getTrackOffset({
    tracks,
    offsetY,
    sourceTrackIndex,
    allItems: allItems,
    makesSenseToInsertTrackAtTop,
    makesSenseToInsertTrackAtBottom,
    draggedItems: lead,
  });

  if (isMultiItemDrag) {
    // A group stops at the last row offset that keeps every clip on its own
    // kind of row; sound never opens new rows.
    const staysOnItsSide = (rowOffset: number) =>
      lead.every((item) => {
        const row = item.trackIndex + rowOffset;
        const target = tracks[row];
        return target
          ? isAudioTrack(target) === grabbedSound
          : !grabbedSound && row < 0;
      });

    if (trackOffsetResult.type === "move") {
      let rowOffset = trackOffsetResult.trackOffset;
      while (rowOffset !== 0 && !staysOnItsSide(rowOffset)) {
        rowOffset -= Math.sign(rowOffset);
      }
      trackOffsetResult = { ...trackOffsetResult, trackOffset: rowOffset };
    } else if (grabbedSound) {
      trackOffsetResult = { type: "move", direction: "none", trackOffset: 0 };
    }
  }

  const moved =
    lead.length === 1
      ? calculateNewItemPositionForSingleItem({
          draggedItem: lead[0],
          tracks,
          allItems,
          frameOffset,
          trackOffsetResult,
          snapPoint,
        })
      : calculateNewItemPositionForMultipleItems({
          draggedItems: lead,
          draggedItemIds: leadIds,
          tracks,
          allItems,
          frameOffset,
          trackOffsetResult,
          snapPoint,
        });

  if (!moved || follow.length === 0) {
    return moved;
  }

  const movedClicked = moved.positions.find((p) => p.id === clickedItemId);
  const appliedOffset = movedClicked
    ? movedClicked.from - clickedItem.from
    : frameOffset;
  const insertions = moved.trackInsertions;
  const rowAfterInsertions = (trackIndex: number) => {
    if (insertions?.type === "top") {
      return trackIndex + insertions.count;
    }
    if (insertions?.type === "between" && trackIndex >= insertions.trackIndex) {
      return trackIndex + insertions.count;
    }
    return trackIndex;
  };

  return {
    ...moved,
    positions: [
      ...moved.positions,
      ...follow.map((item) => ({
        id: item.id,
        from: Math.max(0, item.from + appliedOffset),
        durationInFrames: item.durationInFrames,
        trackIndex: rowAfterInsertions(item.trackIndex),
      })),
    ],
    itemsBeingDragged: draggedItemIds,
  };
};
