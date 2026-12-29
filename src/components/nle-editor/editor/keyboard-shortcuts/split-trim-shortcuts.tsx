import { PlayerRef } from "@remotion/player";
import React, { useCallback, useEffect } from "react";
import { splitItemsAtFrame } from "../state/actions/split-items-at-frame";
import {
  getPlayheadAfterTrim,
  trimItemsAtFrame,
} from "../state/actions/trim-items-at-frame";
import { isEventTargetInputElement } from "../utils/is-event-target-input-element";
import { withLinked } from "../utils/linking";
import { getMainTrackIndex } from "../utils/magnetic-timeline";
import { useCurrentStateAsRef, useWriteContext } from "../utils/use-context";

export const SplitTrimShortcuts: React.FC<{
  playerRef: React.RefObject<PlayerRef | null>;
}> = ({ playerRef }) => {
  const { setState } = useWriteContext();
  const stateRef = useCurrentStateAsRef();

  const getItemsAtFrame = useCallback(
    (frame: number) => {
      const currentState = stateRef.current;
      if (!currentState) {
        return [];
      }

      const { selectedItems } = currentState;
      const { items, tracks } = currentState.undoableState;

      const isUnderPlayhead = (itemId: string) => {
        const item = items[itemId];
        if (!item || item.durationInFrames <= 1) {
          return false;
        }

        const start = item.from;
        const end = start + item.durationInFrames;
        return frame > start && frame < end;
      };

      const selectedItemsAtFrame = selectedItems.filter(isUnderPlayhead);

      if (selectedItemsAtFrame.length > 0) {
        return selectedItemsAtFrame;
      }

      const mainTrack = tracks[getMainTrackIndex(tracks)] ?? tracks[0];
      if (!mainTrack) {
        return [];
      }

      for (const itemId of mainTrack.items) {
        const item = items[itemId];
        if (!item || item.durationInFrames <= 1) {
          continue;
        }

        const start = item.from;
        const end = start + item.durationInFrames;
        if (frame > start && frame < end) {
          // With nothing selected the cut still takes the V1 clip's linked sound.
          return withLinked(currentState, [itemId]).filter(isUnderPlayhead);
        }
      }

      return [];
    },
    [stateRef],
  );

  const handleSplit = useCallback(
    (frame: number, itemIds: string[]) => {
      setState({
        update: (state) => splitItemsAtFrame({ state, ids: itemIds, frame }),
        commitToUndoStack: true,
      });
    },
    [setState],
  );

  const handleTrim = useCallback(
    (frame: number, direction: "left" | "right", itemIds: string[]) => {
      const playheadAfter = stateRef.current
        ? getPlayheadAfterTrim({
            state: stateRef.current,
            frame,
            direction,
            itemIds,
          })
        : null;

      setState({
        update: (state) =>
          trimItemsAtFrame({
            state,
            frame,
            direction,
            itemIds,
          }),
        commitToUndoStack: true,
      });

      if (playheadAfter !== null) {
        playerRef.current?.seekTo(playheadAfter);
      }
    },
    [playerRef, setState, stateRef],
  );

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isEventTargetInputElement(e)) {
        return;
      }

      const key = e.key.toLowerCase();
      const commandKey = window.navigator.platform.startsWith("Mac")
        ? e.metaKey
        : e.ctrlKey;

      const isSplit = key === "b" && commandKey;
      const isTrimLeft = key === "q" && !e.metaKey && !e.ctrlKey;
      const isTrimRight = key === "w" && !e.metaKey && !e.ctrlKey;

      if (!isSplit && !isTrimLeft && !isTrimRight) {
        return;
      }

      const frame = playerRef.current?.getCurrentFrame();
      if (typeof frame !== "number") {
        return;
      }

      const itemsToEdit = getItemsAtFrame(frame);
      if (itemsToEdit.length === 0) {
        return;
      }

      e.preventDefault();

      if (isSplit) {
        handleSplit(frame, itemsToEdit);
        return;
      }

      handleTrim(frame, isTrimLeft ? "left" : "right", itemsToEdit);
    };

    window.addEventListener("keydown", handleKeyDown);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [getItemsAtFrame, handleSplit, handleTrim, playerRef]);

  return null;
};
