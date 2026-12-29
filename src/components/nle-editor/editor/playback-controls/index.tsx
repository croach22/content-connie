import { PlayerRef } from "@remotion/player";
import React from "react";
import { Mic } from "lucide-react";
import { useVoiceoverContext } from "../voiceover/voiceover-provider";
import { LinkageToggle } from "../action-row/linkage-toggle";
import { LinkedSelectionToggle } from "../action-row/linked-selection-toggle";
import { SnappingToggle } from "../action-row/snapping-toggle";
import { SplitItemTool } from "../action-row/split-item-tool";
import { DeleteSelectedButton } from "../action-row/delete-selected-button";
import {
  FEATURE_ASPECT_RATIO_SELECTOR,
  FEATURE_FULLSCREEN_CONTROL,
  FEATURE_JUMP_TO_END_BUTTON,
  FEATURE_JUMP_TO_START_BUTTON,
  FEATURE_LOOP_BUTTON,
  FEATURE_MUTE_BUTTON,
  FEATURE_SPLIT_ITEM,
  FEATURE_TIMELINE_SNAPPING,
  FEATURE_TIMELINE_ZOOM_SLIDER,
} from "../flags";
import { AspectRatioSelector } from "./aspect-ratio-selector";
import { TimelineZoomSlider } from "../timeline/timeline-zoom-slider";
import { useFps } from "../utils/use-context";
import { FullscreenButton } from "./fullscreen-button";
import { LoopButton } from "./loop-button";
import { MuteButton } from "./mute-button";
import { PlayPauseButton } from "./play-pause";
import { ProjectDurationDisplay } from "./project-duration-display";
import { GoToEndButton, GoToStartButton } from "./seeking";
import { CurrentTimeDisplay } from "./time-display";

export const PlaybackControls: React.FC<{
  playerRef: React.RefObject<PlayerRef | null>;
}> = ({ playerRef }) => {
  const { fps } = useFps();
  return (
    <div className="border-t-editor-starter-border bg-editor-starter-bg relative flex h-12 w-full shrink-0 flex-row items-center justify-between overflow-hidden border-t-[1px] px-4 text-ink">
      <div className="flex flex-1 items-center">
        {FEATURE_SPLIT_ITEM ? <SplitItemTool playerRef={playerRef} /> : null}
        {FEATURE_TIMELINE_SNAPPING ? <SnappingToggle /> : null}
        <LinkageToggle />
        <LinkedSelectionToggle />
      </div>
      <div className="flex items-center gap-8">
        <CurrentTimeDisplay playerRef={playerRef} fps={fps} />
        <div className="flex items-center gap-2">
          {FEATURE_JUMP_TO_START_BUTTON && (
            <GoToStartButton playerRef={playerRef} />
          )}
          <PlayPauseButton playerRef={playerRef} />
          {FEATURE_JUMP_TO_END_BUTTON && (
            <GoToEndButton playerRef={playerRef} />
          )}
        </div>
        <ProjectDurationDisplay fps={fps} />
      </div>
      <div className="flex flex-1 items-center justify-end gap-2">
        {FEATURE_ASPECT_RATIO_SELECTOR && <AspectRatioSelector />}
        {FEATURE_LOOP_BUTTON && <LoopButton />}
        {FEATURE_MUTE_BUTTON && <MuteButton playerRef={playerRef} />}
        {FEATURE_FULLSCREEN_CONTROL && (
          <FullscreenButton playerRef={playerRef} />
        )}
        {FEATURE_TIMELINE_ZOOM_SLIDER && <TimelineZoomSlider />}
      </div>
    </div>
  );
};

// The editor grid splits the old single bar in two: playback sits under the
// viewer it drives, and the edit tools sit on the timeline they act on.

/** Under the viewer: time, transport, duration, and how the frame is shown. */
export const ViewerTransport: React.FC<{
  playerRef: React.RefObject<PlayerRef | null>;
}> = ({ playerRef }) => {
  const { fps } = useFps();
  return (
    <div className="relative flex h-10 w-full shrink-0 items-center gap-2 overflow-hidden border-t border-editor-starter-border px-3 text-ink">
      <div className="flex min-w-0 flex-1 items-center gap-1.5 text-[12px] tabular-nums">
        <CurrentTimeDisplay playerRef={playerRef} fps={fps} />
        <span className="text-ink-3">/</span>
        <span className="text-ink-3">
          <ProjectDurationDisplay fps={fps} />
        </span>
      </div>
      <div className="flex items-center gap-1">
        {FEATURE_JUMP_TO_START_BUTTON && (
          <GoToStartButton playerRef={playerRef} />
        )}
        <PlayPauseButton playerRef={playerRef} />
        {FEATURE_JUMP_TO_END_BUTTON && <GoToEndButton playerRef={playerRef} />}
      </div>
      <div className="flex flex-1 items-center justify-end gap-1">
        {FEATURE_ASPECT_RATIO_SELECTOR && <AspectRatioSelector />}
        {FEATURE_LOOP_BUTTON && <LoopButton />}
        {FEATURE_MUTE_BUTTON && <MuteButton playerRef={playerRef} />}
        {FEATURE_FULLSCREEN_CONTROL && (
          <FullscreenButton playerRef={playerRef} />
        )}
      </div>
    </div>
  );
};

/** On top of the timeline: the edit tools, voiceover, and zoom. */
export const TimelineToolbar: React.FC<{
  playerRef: React.RefObject<PlayerRef | null>;
}> = ({ playerRef }) => {
  const voiceover = useVoiceoverContext();
  return (
    <div className="relative flex h-9 w-full shrink-0 items-center gap-1 overflow-hidden border-t border-editor-starter-border px-2 text-ink">
      {/* Split stays on S, Q and W; the toolbar carries only worded controls. */}
      {FEATURE_TIMELINE_SNAPPING ? <SnappingToggle /> : null}
      <LinkageToggle />
      <DeleteSelectedButton />
      {voiceover ? (
        <>
          <span className="mx-1 h-4 w-px bg-[var(--editor-hairline)]" />
          <button
            type="button"
            onClick={voiceover.onClickAdd}
            disabled={voiceover.isRecording}
            title="Record a voiceover at the playhead"
            className="flex h-7 items-center gap-1.5 rounded-[var(--editor-control-radius)] px-2 text-[12px] text-ink-2 transition-colors hover:bg-black/[0.06] hover:text-ink disabled:opacity-50"
          >
            <Mic className="size-3.5 text-red-600" />
            {voiceover.isRecording ? "Recording…" : "Voiceover"}
          </button>
        </>
      ) : null}
      <div className="ml-auto flex items-center">
        {FEATURE_TIMELINE_ZOOM_SLIDER && <TimelineZoomSlider />}
      </div>
    </div>
  );
};
