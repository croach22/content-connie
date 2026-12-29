import React, { useMemo } from "react";
import { getLinkageTie } from "../utils/linking";
import { getItemLeftOffset } from "../utils/position-utils";
import { useFullState } from "../utils/use-context";
import { useDragPreview } from "./drag-preview-provider";
import { TimelineTrackAndLayout } from "./utils/drag/calculate-track-heights";

const TIE_REACH = 8;

// A 1 px line with end ticks from the selected item to the main-track clip it
// follows, drawn above the clips. Must share the tracks' origin (a zero-height
// relative box inside the scrollable container).
export const LinkageTie: React.FC<{
  tracks: TimelineTrackAndLayout[];
  visibleFrames: number;
  timelineWidth: number;
}> = ({ tracks, visibleFrames, timelineWidth }) => {
  const state = useFullState();
  const isDragging = useDragPreview() !== null;

  const line = useMemo(() => {
    const tie = isDragging ? null : getLinkageTie(state);
    if (!tie) {
      return null;
    }
    const rowOf = (id: string) =>
      tracks.find((row) => row.track.items.includes(id));
    const item = state.undoableState.items[tie.itemId];
    const itemRow = rowOf(tie.itemId);
    const clipRow = rowOf(tie.clipId);
    if (!item || !itemRow || !clipRow || itemRow === clipRow) {
      return null;
    }
    const above = itemRow.top < clipRow.top;
    // Reaches into both rows, so the tie shows even when the rows touch.
    const top =
      (above ? itemRow.top + itemRow.height : clipRow.top + clipRow.height) -
      TIE_REACH;
    const bottom = (above ? clipRow.top : itemRow.top) + TIE_REACH;
    return {
      left: Math.round(
        getItemLeftOffset({
          from: item.from,
          totalDurationInFrames: visibleFrames,
          timelineWidth,
        }),
      ),
      top,
      height: Math.max(0, bottom - top),
    };
  }, [isDragging, state, tracks, visibleFrames, timelineWidth]);

  if (!line) {
    return null;
  }

  return (
    <div className="pointer-events-none relative z-[101]">
      <div className="absolute w-px bg-blue-500" style={line}>
        <div className="absolute -left-[3px] top-0 h-px w-[7px] bg-blue-500" />
        <div className="absolute -left-[3px] bottom-0 h-px w-[7px] bg-blue-500" />
      </div>
    </div>
  );
};
