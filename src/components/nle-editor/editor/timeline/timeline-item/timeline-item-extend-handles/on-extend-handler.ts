import type { PlayerRef } from "@remotion/player";
import {
  getAssetFromItem,
  getAssetMaxDurationInFramesFromItem,
} from "../../../assets/utils";
import { DEFAULT_TIMELINE_SNAPPING_THRESHOLD_PIXELS } from "../../../constants";
import { SetState } from "../../../context-provider";
import {
  forceSpecificCursor,
  stopForcingSpecificCursor,
} from "../../../force-specific-cursor";
import { getItemPlaybackRate } from "../../../items/get-item-playback-rate";
import { applySnapPoint } from "../../../state/actions/apply-snap-point";
import { changeItem } from "../../../state/actions/change-item";
import {
  extendLeft,
  getMinimumFromWhenExtendingLeft,
  getMinimumFromWhenExtendingLeftBasedOnAsset,
} from "../../../state/actions/extend-left";
import { extendRight } from "../../../state/actions/extend-right";
import {
  markItemAsBeingTrimmed,
  unmarkItemAsBeingTrimmed,
} from "../../../state/actions/mark-item-as-being-trimmed";
import { setSelectedItems } from "../../../state/actions/set-selected-items";
import { EditorState } from "../../../state/types";
import { getCompositionDuration } from "../../../utils/get-composition-duration";
import { getVisibleFrames } from "../../../utils/get-visible-frames";
import { getTrimSet } from "../../../utils/linking";
import {
  getMainTrackIndex,
  isMagnetic,
} from "../../../utils/magnetic-timeline";
import { getOffsetOfTrack } from "../../../utils/position-utils";
import { removeEmptyTracks } from "../../../utils/remove-empty-tracks";
import { timelineScrollContainerRef } from "../../../utils/restore-scroll-after-zoom";
import { applyTrimGesture } from "../../../utils/ripple-edit";
import {
  calculateSelectionAndDragState,
  getSelectionGroup,
  hasExceededMoveThreshold,
} from "../../../utils/selection-utils";
import { getTrackIndexOfItem } from "../../utils/get-track-index-of-item";
import {
  applySnapping,
  collectSnapPoints,
  getExtraSnapTargets,
  SnapPoint,
} from "../../utils/snap-points";

type ExtendType =
  | {
      type: "left";
      clickedItemId: string;
    }
  | {
      type: "right";
      clickedItemId: string;
    };

export type TrimPreviewCallbacks = {
  update: (params: { assetTime: number; timelineFrame: number }) => void;
  close: () => void;
};

type ItemMap = EditorState["undoableState"]["items"];
type TrackList = EditorState["undoableState"]["tracks"];

// Use when all ids are valid items; simple ascending order by start frame.
const sortIdsByFrom = (items: ItemMap, ids: string[]) => {
  return [...ids].sort((a, b) => items[a].from - items[b].from);
};

const getSortedTrackItems = (
  tracks: TrackList,
  items: ItemMap,
  trackIndex: number,
) => {
  if (trackIndex < 0) {
    return [];
  }

  return sortIdsByFrom(items, tracks[trackIndex].items);
};

const shiftItemsByDelta = ({
  state,
  itemIds,
  delta,
}: {
  state: EditorState;
  itemIds: string[];
  delta: number;
}): EditorState => {
  if (delta === 0 || itemIds.length === 0) {
    return state;
  }

  let updatedState = state;

  for (const id of itemIds) {
    updatedState = changeItem(updatedState, id, (prevItem) => {
      const newFrom = prevItem.from + delta;

      if (newFrom === prevItem.from) {
        return prevItem;
      }

      return {
        ...prevItem,
        from: newFrom,
      };
    });
  }

  return updatedState;
};

const rebaseTimelineStartToZero = (state: EditorState): EditorState => {
  const entries = Object.entries(state.undoableState.items);
  if (entries.length === 0) {
    return state;
  }

  let minFrom = Infinity;
  for (const [, item] of entries) {
    if (item.from < minFrom) {
      minFrom = item.from;
    }
  }

  if (!Number.isFinite(minFrom) || minFrom <= 0) {
    return state;
  }

  return shiftItemsByDelta({
    state,
    itemIds: entries.map(([itemId]) => itemId),
    delta: -minFrom,
  });
};

export const onExtendHandler = ({
  pointerDownEvent,
  setState,
  timelineWidth,
  stateAsRef,
  extend,
  height,
  onDragEnd,
  previewCallbacks,
  playerRef,
}: {
  pointerDownEvent: React.PointerEvent<HTMLDivElement>;
  setState: SetState;
  timelineWidth: number;
  stateAsRef: React.RefObject<EditorState>;
  extend: ExtendType;
  height: number;
  onDragEnd: () => void;
  previewCallbacks?: TrimPreviewCallbacks;
  playerRef?: React.RefObject<PlayerRef | null>;
}) => {
  // Handle selection with multi-select support
  const multiSelect = pointerDownEvent.metaKey || pointerDownEvent.shiftKey;

  const currentState = stateAsRef.current;
  if (!currentState) {
    return;
  }

  const { undoableState, selectedItems } = currentState;
  const { tracks, items, fps, assets } = undoableState;
  const isolate = pointerDownEvent.altKey;
  const { newSelectedItems: selectionAfterClick } =
    calculateSelectionAndDragState({
      clickedItem: items[extend.clickedItemId],
      currentSelectedItemIds: selectedItems,
      isMultiSelectMode: multiSelect,
      group: getSelectionGroup(currentState, extend.clickedItemId, isolate),
      isolate,
    });
  // The handle only moves the selected clips whose edge lines up with it.
  const newSelectedItems = getTrimSet({
    items,
    selectedIds: selectionAfterClick,
    clickedId: extend.clickedItemId,
    side: extend.type,
  });

  setState({
    update: (state) => {
      let newState = setSelectedItems(state, selectionAfterClick);

      for (const itemId of newSelectedItems) {
        const item = items[itemId];
        if (!item) {
          continue;
        }

        const playbackRate = getItemPlaybackRate(item);

        const maxDuration = getAssetMaxDurationInFramesFromItem({
          item,
          assets,
          fps: state.undoableState.fps,
          playbackRate,
        });
        const minimumFrom = getMinimumFromWhenExtendingLeftBasedOnAsset({
          prevItem: item,
          fps: state.undoableState.fps,
        });

        const trackIndex = getTrackIndexOfItem({
          itemId,
          tracks,
        });
        const trackItemsSorted = getSortedTrackItems(tracks, items, trackIndex);
        const itemIndex = trackItemsSorted.findIndex((id) => id === itemId);
        const shouldIgnoreTrackBlocking =
          isMagnetic(undoableState) &&
          trackIndex === getMainTrackIndex(tracks);
        const minFrom =
          extend.type === "left" && itemIndex !== -1
            ? getMinimumFromWhenExtendingLeft({
                trackItemsSorted,
                items,
                itemIndex,
                fps: state.undoableState.fps,
                prevItem: item,
                ignoreTrackBlocking: shouldIgnoreTrackBlocking,
              })
            : minimumFrom;

        const top = getOffsetOfTrack({
          trackIndex,
          tracks,
          items,
        });

        newState = markItemAsBeingTrimmed({
          state: newState,
          itemId,
          side: extend.type === "left" ? "left" : "right",
          maxDurationInFrames: maxDuration,
          minFrom: minFrom,
          trackIndex,
          top,
          height,
        });
      }

      return newState;
    },
    commitToUndoStack: false,
  });

  forceSpecificCursor(extend.type === "left" ? "e-resize" : "w-resize");

  const startX = pointerDownEvent.clientX;

  const initialScrollLeft = timelineScrollContainerRef.current?.scrollLeft ?? 0;

  const compositionDurationInFrames = getCompositionDuration(
    Object.values(items),
  );

  const visibleFrames = getVisibleFrames({
    fps: fps,
    totalDurationInFrames: compositionDurationInFrames,
  });
  const pixelsPerFrame = timelineWidth / visibleFrames;

  let lastOffsetInFrames = 0;
  let lastPreviewTime: number | null = null;
  let lastPreviewFrame: number | null = null;
  let lastCommittedStartFrame: number | null = null;

  // Precompute snap points for this trim gesture
  const snapPoints = collectSnapPoints({
    tracks,
    items,
    excludeItemIds: newSelectedItems,
    ...getExtraSnapTargets(currentState),
  });

  const fromPointerEvent = (
    pointerEvent: PointerEvent,
    commitToUndoStack: boolean,
  ) => {
    // Account for timeline container scroll changes during dragging
    const currentScrollLeft =
      timelineScrollContainerRef.current?.scrollLeft ?? 0;
    const scrollDelta = currentScrollLeft - initialScrollLeft;

    const offsetX = pointerEvent.clientX - startX + scrollDelta;
    let offsetInFrames = Math.round((offsetX / timelineWidth) * visibleFrames);

    // Apply snapping if enabled
    const currentState = stateAsRef.current;
    let snapPointToApply: SnapPoint | null = null;

    if (
      currentState &&
      currentState.isSnappingEnabled === true &&
      newSelectedItems.length > 0
    ) {
      // Get the item being trimmed
      const trimmedItem = items[extend.clickedItemId];
      if (trimmedItem) {
        // Calculate what the new duration would be after this offset
        let wouldBeValidTrim = true;
        let newDurationAfterOffset: number;

        if (extend.type === "left") {
          // For left trim, duration changes inversely with offset
          newDurationAfterOffset =
            trimmedItem.durationInFrames - offsetInFrames;
        } else {
          // For right trim, duration changes directly with offset
          newDurationAfterOffset =
            trimmedItem.durationInFrames + offsetInFrames;
        }

        // Check if the trim would result in a valid duration (minimum 1 frame)
        if (newDurationAfterOffset < 1) {
          wouldBeValidTrim = false;
        }

        // Only apply snapping if the trim operation would be valid
        if (wouldBeValidTrim) {
          // Calculate target position based on trim side
          let targetFrame: number;
          if (extend.type === "left") {
            // For left trim, we're adjusting the start position
            targetFrame = trimmedItem.from + offsetInFrames;
          } else {
            // For right trim, we're adjusting the end position
            targetFrame =
              trimmedItem.from + trimmedItem.durationInFrames + offsetInFrames;
          }

          // Apply snapping
          const { snappedFrame, activeSnapPoint } = applySnapping({
            targetFrame,
            snapPoints: snapPoints,
            pixelThreshold: DEFAULT_TIMELINE_SNAPPING_THRESHOLD_PIXELS,
            timelineWidth,
            visibleFrames,
            isSnappingEnabled: currentState.isSnappingEnabled,
          });
          if (!commitToUndoStack) {
            snapPointToApply = activeSnapPoint;
          }

          // Adjust offset based on snapping
          if (extend.type === "left") {
            offsetInFrames = snappedFrame - trimmedItem.from;
          } else {
            offsetInFrames =
              snappedFrame - (trimmedItem.from + trimmedItem.durationInFrames);
          }
        }
      }
    }

    if (offsetInFrames === lastOffsetInFrames && !commitToUndoStack) {
      return;
    }

    lastOffsetInFrames = offsetInFrames;

    const previewTrim = () => {
      if (!previewCallbacks) {
        return;
      }

      const trimmedItem = items[extend.clickedItemId];
      const previewState = stateAsRef.current;
      const previewItems = previewState?.undoableState.items ?? items;
      const previewTracks = previewState?.undoableState.tracks ?? tracks;
      const currentItem = previewItems[extend.clickedItemId] ?? trimmedItem;

      if (!trimmedItem || !currentItem || currentItem.type !== "video") {
        return;
      }
      const itemFps = fps === 0 ? 1 : fps;
      const trackIndex = getTrackIndexOfItem({
        itemId: extend.clickedItemId,
        tracks: previewTracks,
      });
      if (trackIndex < 0) {
        return;
      }

      const trackItemsSorted = getSortedTrackItems(
        previewTracks,
        previewItems,
        trackIndex,
      );
      const itemIndex = trackItemsSorted.findIndex(
        (id) => id === extend.clickedItemId,
      );
      if (itemIndex === -1) {
        return;
      }

      const shouldIgnoreTrackBlocking =
        isMagnetic(undoableState) &&
        trackIndex === getMainTrackIndex(previewTracks);
      let simulatedItem: typeof currentItem = currentItem;

      if (extend.type === "left") {
        simulatedItem = extendLeft({
          prevItem: currentItem,
          trackItemsSorted,
          itemIndex,
          initialFrom: trimmedItem.from,
          fps,
          items: previewItems,
          initialDurationInFrames: trimmedItem.durationInFrames,
          offsetInFrames,
          pixelsPerFrame,
          ignoreTrackBlocking: shouldIgnoreTrackBlocking,
        }) as typeof currentItem;
      } else {
        const asset = getAssetFromItem({
          item: currentItem,
          assets,
        });
        if (!asset || asset.type !== "video") {
          return;
        }

        simulatedItem = extendRight({
          prevItem: currentItem,
          trackItemsSorted,
          itemIndex,
          initialDurationInFrames: trimmedItem.durationInFrames,
          initialFrom: trimmedItem.from,
          asset,
          items: previewItems,
          fps,
          offsetInFrames,
          pixelsPerFrame,
          visibleFrames,
          ignoreTrackBlocking: shouldIgnoreTrackBlocking,
        }) as typeof currentItem;
      }

      const targetFrame =
        extend.type === "left"
          ? simulatedItem.from
          : simulatedItem.from + simulatedItem.durationInFrames - 1;

      if (!Number.isFinite(targetFrame)) {
        return;
      }

      if (previewCallbacks) {
        const previewTime =
          extend.type === "left"
            ? simulatedItem.videoStartFromInSeconds
            : simulatedItem.videoStartFromInSeconds +
              simulatedItem.durationInFrames / itemFps;

        if (!Number.isFinite(previewTime)) {
          return;
        }

        if (!commitToUndoStack && lastPreviewTime === previewTime) {
          return;
        }

        lastPreviewTime = previewTime;
        previewCallbacks.update({
          assetTime: previewTime,
          timelineFrame: targetFrame,
        });
        return;
      }

      const player = playerRef?.current;
      if (!player) {
        return;
      }

      const roundedFrame = Math.max(0, Math.round(targetFrame));

      if (!commitToUndoStack && lastPreviewFrame === roundedFrame) {
        return;
      }

      lastPreviewFrame = roundedFrame;
      player.seekTo(roundedFrame);
    };

    previewTrim();

    setState({
      update: (state) => {
        // Always worked out from where the drag started, so the result depends
        // only on how far the handle is from there, never on the path taken.
        let newState = applyTrimGesture({
          base: { ...state, undoableState },
          ids: newSelectedItems,
          side: extend.type,
          offsetInFrames,
          pixelsPerFrame,
          visibleFrames,
        });

        newState = applySnapPoint({
          state: newState,
          snapPoint: snapPointToApply,
        });

        if (commitToUndoStack) {
          if (newState.undoableState !== undoableState) {
            newState = {
              ...newState,
              undoableState: {
                ...newState.undoableState,
                tracks: removeEmptyTracks(newState.undoableState.tracks),
              },
            };

            if (isMagnetic(newState.undoableState)) {
              newState = rebaseTimelineStartToZero(newState);
            }
          }

          if (extend.type === "left") {
            const updatedItem =
              newState.undoableState.items[extend.clickedItemId];
            if (updatedItem) {
              lastCommittedStartFrame = Math.max(
                0,
                Math.round(updatedItem.from),
              );
            }
          }
        }

        return newState;
      },
      commitToUndoStack,
    });
  };

  let hasStartedExtend = false;
  let lastPointerEvent: PointerEvent | null = null;
  let scheduledFrame: number | null = null;

  // At most one trim update per painted frame: pointer events arrive faster
  // than that, and each update re-lays-out the timeline and the player.
  const scheduleUpdate = () => {
    if (scheduledFrame !== null) {
      return;
    }
    scheduledFrame = requestAnimationFrame(() => {
      scheduledFrame = null;
      if (lastPointerEvent) {
        fromPointerEvent(lastPointerEvent, false);
      }
    });
  };

  const onPointerMove = (pointerMoveEvent: PointerEvent) => {
    lastPointerEvent = pointerMoveEvent;
    if (!hasStartedExtend) {
      if (!hasExceededMoveThreshold(startX, 0, pointerMoveEvent.clientX, 0)) {
        return; // wait until threshold exceeded
      }
      hasStartedExtend = true;
    }

    scheduleUpdate();
  };

  // account for `useTimelineContainerAutoScroll`
  const onScroll = () => {
    if (hasStartedExtend && lastPointerEvent) {
      scheduleUpdate();
    }
  };

  const onPointerUp = (pointerUpEvent: PointerEvent) => {
    stopForcingSpecificCursor();

    // A pending update must not land after the committing one below.
    if (scheduledFrame !== null) {
      cancelAnimationFrame(scheduledFrame);
      scheduledFrame = null;
    }

    if (hasStartedExtend) {
      fromPointerEvent(pointerUpEvent, true);
    }

    setState({
      update: (state) => {
        let newState = state;

        for (const itemId of newSelectedItems) {
          newState = unmarkItemAsBeingTrimmed({
            state: newState,
            itemId,
          });
        }

        newState = applySnapPoint({
          state: newState,
          snapPoint: null,
        });

        return newState;
      },
      commitToUndoStack: false,
    });

    if (extend.type === "left" && lastCommittedStartFrame !== null) {
      playerRef?.current?.seekTo(lastCommittedStartFrame);
    }
    lastCommittedStartFrame = null;

    onDragEnd?.();
    previewCallbacks?.close();
    lastPreviewTime = null;
    lastPreviewFrame = null;

    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerUp);
    timelineScrollContainerRef.current?.removeEventListener("scroll", onScroll);
  };

  window.addEventListener("pointermove", onPointerMove);
  window.addEventListener("pointerup", onPointerUp);
  timelineScrollContainerRef.current?.addEventListener("scroll", onScroll);
};
