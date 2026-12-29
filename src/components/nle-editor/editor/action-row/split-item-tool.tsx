import { PlayerRef } from "@remotion/player";
import React, { useCallback, useMemo } from "react";
import { ScissorsIcon } from "../icons/scissors";
import { TrimLeftIcon } from "../icons/trim-left";
import { TrimRightIcon } from "../icons/trim-right";
import { expandToLinked } from "../utils/linking";
import { getMainTrackIndex } from "../utils/magnetic-timeline";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { splitItemsAtFrame } from "../state/actions/split-items-at-frame";
import {
  getPlayheadAfterTrim,
  trimItemsAtFrame,
} from "../state/actions/trim-items-at-frame";
import {
  useAllItems,
  useCurrentStateAsRef,
  useFullState,
  useSelectedItems,
  useTracks,
  useWriteContext,
} from "../utils/use-context";
import { useTimelinePosition } from "../utils/use-timeline-position";

export function SplitItemTool({
  playerRef,
}: {
  playerRef: React.RefObject<PlayerRef | null>;
}) {
  const timelineWriteContext = useWriteContext();
  const stateRef = useCurrentStateAsRef();

  const { selectedItems } = useSelectedItems();
  const { items } = useAllItems();
  const { tracks } = useTracks();
  const { isLinkedSelectionEnabled } = useFullState();

  const currentFrame = useTimelinePosition({ playerRef });

  const selectedItemsAtFrame = useMemo(() => {
    return selectedItems.filter((itemId) => {
      const item = items[itemId];
      if (!item) {
        return false;
      }

      if (item.durationInFrames <= 1) {
        return false;
      }

      const start = item.from;
      const end = start + item.durationInFrames;
      return currentFrame > start && currentFrame < end;
    });
  }, [currentFrame, items, selectedItems]);

  const fallbackRowItem = useMemo(() => {
    const mainTrack = tracks[getMainTrackIndex(tracks)];
    const primaryTrack = mainTrack ?? tracks[0];
    if (!primaryTrack) {
      return null;
    }

    for (const itemId of primaryTrack.items) {
      const item = items[itemId];
      if (!item || item.durationInFrames <= 1) {
        continue;
      }

      const start = item.from;
      const end = start + item.durationInFrames;
      if (currentFrame > start && currentFrame < end) {
        return itemId;
      }
    }

    return null;
  }, [currentFrame, items, tracks]);

  const itemsToSplit = useMemo(() => {
    if (selectedItemsAtFrame.length > 0) {
      return selectedItemsAtFrame;
    }

    if (!fallbackRowItem) {
      return [];
    }

    // With nothing selected the cut still takes the V1 clip's linked sound.
    const withPartners = isLinkedSelectionEnabled
      ? expandToLinked(items, [fallbackRowItem])
      : [fallbackRowItem];
    return withPartners.filter((itemId) => {
      const item = items[itemId];
      return (
        item.durationInFrames > 1 &&
        currentFrame > item.from &&
        currentFrame < item.from + item.durationInFrames
      );
    });
  }, [
    currentFrame,
    fallbackRowItem,
    isLinkedSelectionEnabled,
    items,
    selectedItemsAtFrame,
  ]);

  const canSplit = itemsToSplit.length > 0;

  const handleTrim = useCallback(
    (direction: "left" | "right") => {
      if (!canSplit) {
        return;
      }

      const playheadAfter = stateRef.current
        ? getPlayheadAfterTrim({
            state: stateRef.current,
            frame: currentFrame,
            direction,
            itemIds: itemsToSplit,
          })
        : null;

      timelineWriteContext.setState({
        update: (state) =>
          trimItemsAtFrame({
            state,
            frame: currentFrame,
            direction,
            itemIds: itemsToSplit,
          }),
        commitToUndoStack: true,
      });

      if (playheadAfter !== null) {
        playerRef.current?.seekTo(playheadAfter);
      }
    },
    [
      canSplit,
      currentFrame,
      itemsToSplit,
      playerRef,
      stateRef,
      timelineWriteContext,
    ],
  );

  const handleSplitClip = useCallback(() => {
    if (!canSplit) return;

    timelineWriteContext.setState({
      update: (state) =>
        splitItemsAtFrame({ state, ids: itemsToSplit, frame: currentFrame }),
      commitToUndoStack: true,
    });
  }, [canSplit, timelineWriteContext, itemsToSplit, currentFrame]);

  return (
    <TooltipProvider delayDuration={200}>
      <div className="flex items-center gap-2">
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              onClick={() => handleTrim("left")}
              disabled={!canSplit}
              className="editor-starter-focus-ring flex h-10 w-10 cursor-pointer items-center justify-center text-ink transition-colors disabled:cursor-not-allowed disabled:opacity-50"
              title="Trim Left"
              aria-label="Trim Clip Left"
            >
              <TrimLeftIcon className="w-4" />
            </button>
          </TooltipTrigger>
          <TooltipContent className="border border-black/10 bg-editor-starter-panel text-ink shadow-lg">
            Trim Left (Q)
          </TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              onClick={handleSplitClip}
              disabled={!canSplit}
              className="editor-starter-focus-ring flex h-10 w-10 cursor-pointer items-center justify-center text-ink transition-colors disabled:cursor-not-allowed disabled:opacity-50"
              title="Split Clip at Playhead"
              aria-label="Split Clip at Playhead"
            >
              <ScissorsIcon className="w-4" />
            </button>
          </TooltipTrigger>
          <TooltipContent className="border border-black/10 bg-editor-starter-panel text-ink shadow-lg">
            Split (Ctrl/Cmd+B)
          </TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              onClick={() => handleTrim("right")}
              disabled={!canSplit}
              className="editor-starter-focus-ring flex h-10 w-10 cursor-pointer items-center justify-center text-ink transition-colors disabled:cursor-not-allowed disabled:opacity-50"
              title="Trim Right"
              aria-label="Trim Clip Right"
            >
              <TrimRightIcon className="w-4" />
            </button>
          </TooltipTrigger>
          <TooltipContent className="border border-black/10 bg-editor-starter-panel text-ink shadow-lg">
            Trim Right (W)
          </TooltipContent>
        </Tooltip>
      </div>
    </TooltipProvider>
  );
}
