import { PlayerRef } from "@remotion/player";
import React, { useEffect } from "react";
import { MIN_TIMELINE_ZOOM } from "../constants";
import { useTimelineSize } from "../timeline/utils/use-timeline-size";
import { useTimelineZoom } from "../timeline/utils/use-timeline-zoom";
import {
  getAdjacentCutFrame,
  getMainTrackCutFrames,
} from "../utils/cut-points";
import {
  isEventTargetArrowNavigable,
  isEventTargetTextEntry,
} from "../utils/is-event-target-input-element";
import {
  getShuttleRate,
  nextShuttleRate,
  setShuttleRate,
} from "../utils/shuttle-rate";
import { useCurrentStateAsRef } from "../utils/use-context";

const KEY_ZOOM_STEP = 0.1;

// J/K/L shuttle, Up/Down to the previous/next main-track cut, = and - timeline
// zoom, Shift+Z fit. Plain keys only, so Cmd+= (browser zoom), Shift+L and
// Cmd+Shift+Z keep their meaning; never fires while typing.
export const NavigationShortcuts: React.FC<{
  playerRef: React.RefObject<PlayerRef | null>;
}> = ({ playerRef }) => {
  const stateRef = useCurrentStateAsRef();
  const { setZoom } = useTimelineZoom();
  const { maxZoom } = useTimelineSize();

  // Space or the play button after a shuttle must play forward at normal speed.
  useEffect(() => {
    const player = playerRef.current;
    if (!player) {
      return;
    }
    const onPause = () => setShuttleRate(1);
    player.addEventListener("pause", onPause);
    return () => player.removeEventListener("pause", onPause);
  }, [playerRef]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isEventTargetTextEntry(e)) {
        return;
      }

      const player = playerRef.current;

      if (e.shiftKey) {
        if (e.code === "KeyZ") {
          e.preventDefault();
          setZoom(MIN_TIMELINE_ZOOM);
        }
        return;
      }

      switch (e.code) {
        case "KeyK": {
          e.preventDefault();
          player?.pause();
          setShuttleRate(1);
          return;
        }
        case "KeyL":
        case "KeyJ": {
          if (!player) {
            return;
          }
          e.preventDefault();
          setShuttleRate(
            nextShuttleRate({
              current: getShuttleRate(),
              isPlaying: player.isPlaying(),
              direction: e.code === "KeyL" ? 1 : -1,
            }),
          );
          player.play();
          return;
        }
        case "ArrowUp":
        case "ArrowDown": {
          const state = stateRef.current;
          if (!player || !state || isEventTargetArrowNavigable(e)) {
            return;
          }
          e.preventDefault();
          const { tracks, items } = state.undoableState;
          const target = getAdjacentCutFrame(
            getMainTrackCutFrames(tracks, items),
            player.getCurrentFrame(),
            e.code === "ArrowUp" ? "previous" : "next",
          );
          if (target !== null) {
            player.seekTo(target);
          }
          return;
        }
        case "Equal": {
          e.preventDefault();
          setZoom((prev) => Math.min(maxZoom, prev + KEY_ZOOM_STEP));
          return;
        }
        case "Minus": {
          e.preventDefault();
          setZoom((prev) => Math.max(MIN_TIMELINE_ZOOM, prev - KEY_ZOOM_STEP));
          return;
        }
        default:
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [maxZoom, playerRef, setZoom, stateRef]);

  return null;
};
