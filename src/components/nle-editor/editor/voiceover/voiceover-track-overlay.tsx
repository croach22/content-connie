import { useMemo } from "react";
import { Mic } from "lucide-react";
import { useVoiceoverContext } from "./voiceover-provider";
import { isVoiceoverTrack } from "./voiceover-track-utils";
import { useFps } from "../utils/use-context";
import { TICKS_HEIGHT } from "../timeline/ticks/constants";
import { TIMELINE_HORIZONTAL_PADDING } from "../constants";
import { TimelineTrackAndLayout } from "../timeline/utils/drag/calculate-track-heights";

export const VoiceoverTrackOverlay: React.FC<{
  tracksAndLayout: TimelineTrackAndLayout[];
  visibleFrames: number;
  timelineWidth: number;
}> = ({ tracksAndLayout, visibleFrames, timelineWidth }) => {
  const ctx = useVoiceoverContext();
  const { fps } = useFps();

  const firstVoLayout = useMemo(
    () => tracksAndLayout.find((t) => isVoiceoverTrack(t.track)),
    [tracksAndLayout],
  );

  if (!ctx || !firstVoLayout) return null;

  const pxPerFrame = visibleFrames > 0 ? timelineWidth / visibleFrames : 0;
  const top = TICKS_HEIGHT + firstVoLayout.top;

  // Recording indicator — growing red bar on the voiceover track
  if (ctx.isRecording && ctx.recordStartFrame !== null) {
    const recDurationFrames = Math.max(1, Math.round(ctx.recDuration * fps));
    const leftPx = ctx.recordStartFrame * pxPerFrame;
    const widthPx = Math.max(2, recDurationFrames * pxPerFrame);

    return (
      <div
        className="pointer-events-none absolute"
        style={{
          top,
          height: firstVoLayout.height,
          left: TIMELINE_HORIZONTAL_PADDING,
          right: 0,
          zIndex: 2,
        }}
      >
        <div
          className="absolute flex items-center gap-1 overflow-hidden rounded border border-red-500/60 bg-red-500/20 px-1.5 text-[10px] font-medium text-red-600"
          style={{
            top: 2,
            left: leftPx,
            width: widthPx,
            height: firstVoLayout.height - 4,
          }}
        >
          <Mic className="h-2.5 w-2.5 shrink-0 animate-pulse" />
          <span className="truncate">Recording...</span>
        </div>
      </div>
    );
  }

  // Starting a recording lives on the timeline toolbar's Voiceover button;
  // this overlay only draws the take while it records.
  return null;
};
