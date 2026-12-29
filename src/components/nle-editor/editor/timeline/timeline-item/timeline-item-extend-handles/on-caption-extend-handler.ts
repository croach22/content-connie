import type { PlayerRef } from "@remotion/player";
import { CaptionAsset } from "../../../assets/assets";
import { SetState } from "../../../context-provider";
import {
  forceSpecificCursor,
  stopForcingSpecificCursor,
} from "../../../force-specific-cursor";
import { rescalePage } from "../../../items/captions/rescale-page";
import { setSelectedItems } from "../../../state/actions/set-selected-items";
import { EditorState } from "../../../state/types";
import { getCompositionDuration } from "../../../utils/get-composition-duration";
import { getVisibleFrames } from "../../../utils/get-visible-frames";
import { timelineScrollContainerRef } from "../../../utils/restore-scroll-after-zoom";
import { hasExceededMoveThreshold } from "../../../utils/selection-utils";
import { getTrackIndexOfItem } from "../../utils/get-track-index-of-item";

/**
 * Caption-page edge-drag. Captions aren't trimmed against a media asset like
 * video/audio — a page's asset just holds its own word tokens — so the generic
 * `onExtendHandler` clamps a caption to its last token's end (you can't drag it
 * past the spoken words) and never rescales the tokens, which the renderer then
 * clamps right back. This handler instead mirrors the Pages panel's numeric
 * retime: dragging an edge changes the page's `from` / `durationInFrames` /
 * `captionStartInSeconds` AND proportionally rescales its word tokens into the
 * new window, so the words re-spread to fill the page live. Panel retime and
 * timeline drag are the same operation.
 *
 * Kept as its own handler (not a branch inside `onExtendHandler`) so caption/
 * asset logic stays out of the shared timeline-core trim path used by every
 * other item type.
 */
export const onCaptionExtendHandler = ({
  pointerDownEvent,
  setState,
  timelineWidth,
  stateAsRef,
  side,
  itemId,
  onDragEnd,
  playerRef,
}: {
  pointerDownEvent: React.PointerEvent<HTMLDivElement>;
  setState: SetState;
  timelineWidth: number;
  stateAsRef: React.RefObject<EditorState>;
  side: "left" | "right";
  itemId: string;
  onDragEnd: () => void;
  playerRef?: React.RefObject<PlayerRef | null>;
}) => {
  const currentState = stateAsRef.current;
  if (!currentState) {
    return;
  }

  const { undoableState } = currentState;
  const { tracks, items, fps, assets } = undoableState;
  const normalizedFps = fps === 0 ? 1 : fps;

  const item = items[itemId];
  if (!item || item.type !== "captions") {
    return;
  }

  // Snapshot the original page window + tokens once. Every move rescales from
  // this snapshot (not the last frame's mutated state) so the map is idempotent.
  const originalFrom = item.from;
  const originalDuration = item.durationInFrames;
  const originalStartMs = item.captionStartInSeconds * 1000;
  const originalEndMs =
    originalStartMs + (originalDuration / normalizedFps) * 1000;
  const assetId = item.assetId;
  const originalAsset = assets[assetId] as CaptionAsset | undefined;
  const originalCaptions =
    originalAsset && originalAsset.type === "caption"
      ? originalAsset.captions
      : null;

  // Neighbor bounds on this page's own track: don't let the dragged edge cross a
  // sibling caption. (Same-track only — other tracks are independent overlays.)
  const trackIndex = getTrackIndexOfItem({ itemId, tracks });
  let leftBoundFrame = 0;
  let rightBoundFrame = Number.POSITIVE_INFINITY;
  if (trackIndex >= 0) {
    for (const siblingId of tracks[trackIndex].items) {
      if (siblingId === itemId) continue;
      const sibling = items[siblingId];
      if (!sibling) continue;
      const siblingEnd = sibling.from + sibling.durationInFrames;
      if (siblingEnd <= originalFrom) {
        leftBoundFrame = Math.max(leftBoundFrame, siblingEnd);
      } else if (sibling.from >= originalFrom + originalDuration) {
        rightBoundFrame = Math.min(rightBoundFrame, sibling.from);
      }
    }
  }

  const compositionDurationInFrames = getCompositionDuration(
    Object.values(items),
  );
  const visibleFrames = getVisibleFrames({
    fps,
    totalDurationInFrames: compositionDurationInFrames,
  });

  const startX = pointerDownEvent.clientX;
  const initialScrollLeft = timelineScrollContainerRef.current?.scrollLeft ?? 0;

  // Select the page on pointer-down (matches clicking the chip).
  setState({
    update: (state) => setSelectedItems(state, [itemId]),
    commitToUndoStack: false,
  });

  forceSpecificCursor(side === "left" ? "e-resize" : "w-resize");

  // Resolve the drag offset into the new [from, duration] window for this page.
  const resolveWindow = (pointerEvent: PointerEvent) => {
    const currentScrollLeft =
      timelineScrollContainerRef.current?.scrollLeft ?? 0;
    const scrollDelta = currentScrollLeft - initialScrollLeft;
    const offsetX = pointerEvent.clientX - startX + scrollDelta;
    const offsetInFrames = Math.round(
      (offsetX / timelineWidth) * visibleFrames,
    );

    if (side === "right") {
      const originalEndFrame = originalFrom + originalDuration;
      const newEndFrame = Math.min(
        rightBoundFrame,
        Math.max(originalFrom + 1, originalEndFrame + offsetInFrames),
      );
      return { newFrom: originalFrom, newDur: newEndFrame - originalFrom };
    }

    const newFrom = Math.max(
      leftBoundFrame,
      Math.min(
        originalFrom + originalDuration - 1,
        originalFrom + offsetInFrames,
      ),
    );
    return {
      newFrom,
      newDur: originalFrom + originalDuration - newFrom,
    };
  };

  const apply = (
    newFrom: number,
    newDur: number,
    commitToUndoStack: boolean,
  ) => {
    setState({
      commitToUndoStack,
      update: (state) => {
        const it = state.undoableState.items[itemId];
        if (!it || it.type !== "captions") {
          return state;
        }

        const newStartMs = (newFrom / normalizedFps) * 1000;
        const newEndMs = ((newFrom + newDur) / normalizedFps) * 1000;

        const asset = state.undoableState.assets[assetId] as
          | CaptionAsset
          | undefined;
        const nextAssets =
          originalCaptions && asset && asset.type === "caption"
            ? {
                ...state.undoableState.assets,
                [assetId]: {
                  ...asset,
                  captions: rescalePage(
                    originalCaptions,
                    originalStartMs,
                    originalEndMs,
                    newStartMs,
                    newEndMs,
                  ),
                },
              }
            : state.undoableState.assets;

        return {
          ...state,
          undoableState: {
            ...state.undoableState,
            items: {
              ...state.undoableState.items,
              [itemId]: {
                ...it,
                from: newFrom,
                durationInFrames: newDur,
                captionStartInSeconds: newFrom / normalizedFps,
              },
            },
            assets: nextAssets,
          },
        };
      },
    });
  };

  let hasStarted = false;
  let lastPointerEvent: PointerEvent | null = null;

  const onPointerMove = (pointerMoveEvent: PointerEvent) => {
    lastPointerEvent = pointerMoveEvent;
    if (!hasStarted) {
      if (!hasExceededMoveThreshold(startX, 0, pointerMoveEvent.clientX, 0)) {
        return;
      }
      hasStarted = true;
    }
    const { newFrom, newDur } = resolveWindow(pointerMoveEvent);
    apply(newFrom, newDur, false);
  };

  // Re-resolve while the timeline auto-scrolls under a held pointer.
  const onScroll = () => {
    if (hasStarted && lastPointerEvent) {
      const { newFrom, newDur } = resolveWindow(lastPointerEvent);
      apply(newFrom, newDur, false);
    }
  };

  const onPointerUp = (pointerUpEvent: PointerEvent) => {
    stopForcingSpecificCursor();

    if (hasStarted) {
      const { newFrom, newDur } = resolveWindow(pointerUpEvent);
      apply(newFrom, newDur, true);
      playerRef?.current?.seekTo(newFrom);
    }

    onDragEnd();
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerUp);
    timelineScrollContainerRef.current?.removeEventListener("scroll", onScroll);
  };

  window.addEventListener("pointermove", onPointerMove);
  window.addEventListener("pointerup", onPointerUp);
  timelineScrollContainerRef.current?.addEventListener("scroll", onScroll);
};
