import { useMemo } from "react";
import { Mic, Plus, X } from "lucide-react";
import { SIDE_PANEL_WIDTH } from "../timeline/timeline-side-panel/timeline-side-panel";
import { TIMELINE_HORIZONTAL_PADDING } from "../constants";
import { TRACK_DIVIDER_HEIGHT } from "../state/items";
import { IconButton } from "../icon-button";
import { MuteIcon } from "../icons/mute";
import { UnmuteIcon } from "../icons/unmute";
import { Z_INDEX_SIDE_PANEL } from "../z-indices";

export interface VoiceoverClip {
  id: string;
  from: number;
  durationFrames: number;
  label: string;
  audioUrl?: string;
  waveform?: number[];
}

const VO_ROW_HEIGHT = 28;
const VO_TRACK_PADDING = 8;

function computeClipRows(clips: VoiceoverClip[]): VoiceoverClip[][] {
  if (clips.length === 0) return [];
  const sorted = [...clips].sort((a, b) => a.from - b.from);
  const rows: VoiceoverClip[][] = [];
  for (const clip of sorted) {
    let placed = false;
    for (const row of rows) {
      const last = row[row.length - 1];
      if (clip.from >= last.from + last.durationFrames) {
        row.push(clip);
        placed = true;
        break;
      }
    }
    if (!placed) rows.push([clip]);
  }
  return rows;
}

function frameToPx(frame: number, totalFrames: number, timelineWidth: number) {
  if (totalFrames <= 0) return 0;
  return (frame / totalFrames) * timelineWidth;
}

/** Live recording clip — grows based on wall-clock recDuration converted to frames */
const LiveRecordingClip: React.FC<{
  liveFrom: number;
  totalFrames: number;
  timelineWidth: number;
  rowIndex: number;
  recDurationFrames: number;
}> = ({
  liveFrom,
  totalFrames,
  timelineWidth,
  rowIndex,
  recDurationFrames,
}) => {
  const durationFrames = Math.max(1, recDurationFrames);
  const leftPx = frameToPx(liveFrom, totalFrames, timelineWidth);
  const widthPx = Math.max(
    2,
    frameToPx(durationFrames, totalFrames, timelineWidth),
  );

  return (
    <div
      className="absolute flex items-center gap-1 overflow-hidden rounded border border-red-500/60 bg-red-500/20 px-1.5 text-[10px] font-medium text-red-600"
      style={{
        top: rowIndex * VO_ROW_HEIGHT + 2,
        left: leftPx,
        width: widthPx,
        height: VO_ROW_HEIGHT - 4,
      }}
    >
      <Mic className="h-2.5 w-2.5 shrink-0 animate-pulse" />
      <span className="truncate">Recording...</span>
    </div>
  );
};

export const VoiceoverTrackSidePanel: React.FC<{
  trackHeight: number;
  muted: boolean;
  onToggleMute: () => void;
}> = ({ trackHeight, muted, onToggleMute }) => {
  const style = useMemo(
    () => ({
      height: trackHeight,
      minWidth: SIDE_PANEL_WIDTH,
      zIndex: Z_INDEX_SIDE_PANEL,
      borderTopWidth: TRACK_DIVIDER_HEIGHT,
    }),
    [trackHeight],
  );

  return (
    <div
      className="bg-editor-starter-bg sticky left-0 flex shrink-0 items-center gap-2 overflow-hidden border-r border-t border-t-neutral-800/40 pl-4 text-xs"
      style={style}
    >
      <span className="truncate text-left font-medium text-ink-2">
        Voiceover
      </span>
      <IconButton onClick={onToggleMute} aria-label="Mute Voice Over">
        {muted ? (
          <UnmuteIcon className="text-editor-starter-accent size-4" />
        ) : (
          <MuteIcon className="size-4 text-ink-2" />
        )}
      </IconButton>
    </div>
  );
};

export const VoiceoverTrackContent: React.FC<{
  clips: VoiceoverClip[];
  totalFrames: number;
  timelineWidth: number;
  onClickAdd: () => void;
  onDeleteClip: (id: string) => void;
  onSelectClip: (id: string) => void;
  isRecording: boolean;
  liveRecordingFrom: number | null;
  recDurationFrames: number;
}> = ({
  clips,
  totalFrames,
  timelineWidth,
  onClickAdd,
  onDeleteClip,
  onSelectClip,
  isRecording,
  liveRecordingFrom,
  recDurationFrames,
}) => {
  const rows = useMemo(() => computeClipRows(clips), [clips]);
  const hasLive = isRecording && liveRecordingFrom !== null;
  const rowCount = Math.max(rows.length + (hasLive ? 1 : 0), 1);
  const trackHeight = rowCount * VO_ROW_HEIGHT + VO_TRACK_PADDING;

  return (
    <div
      className="relative shrink-0 border-t-neutral-800/40"
      style={{
        height: trackHeight,
        width: timelineWidth,
        borderTopWidth: TRACK_DIVIDER_HEIGHT,
      }}
      onClick={() => onSelectClip("")}
    >
      {clips.length === 0 && !isRecording && (
        <button
          onClick={onClickAdd}
          className="absolute left-1 top-1 flex h-[24px] cursor-pointer items-center gap-1 rounded-md border border-dashed border-red-500/30 bg-red-500/5 px-2.5 text-[10px] text-red-600/70 transition-colors hover:border-red-500/50 hover:bg-red-500/10 hover:text-red-600"
        >
          <Plus className="h-3 w-3" />
          Add voiceover
        </button>
      )}

      {rows.map((row, rowIdx) =>
        row.map((clip) => {
          const leftPx = frameToPx(clip.from, totalFrames, timelineWidth);
          const widthPx = Math.max(
            2,
            frameToPx(clip.durationFrames, totalFrames, timelineWidth),
          );
          return (
            <div
              key={clip.id}
              onClick={(e) => {
                e.stopPropagation();
                onSelectClip(clip.id);
              }}
              className="group absolute cursor-pointer overflow-hidden rounded border border-red-500/40 bg-red-500/10 text-[10px] font-medium text-red-600"
              style={{
                top: rowIdx * VO_ROW_HEIGHT + 2,
                left: leftPx,
                width: widthPx,
                height: VO_ROW_HEIGHT - 4,
              }}
            >
              {clip.waveform && clip.waveform.length > 0 && (
                <div className="absolute inset-0 flex items-center">
                  {clip.waveform.map((peak, i) => (
                    <div
                      key={i}
                      className="shrink-0 rounded-sm bg-red-400/30"
                      style={{
                        width: `${100 / clip.waveform!.length}%`,
                        height: `${Math.max(8, peak * 85)}%`,
                        marginRight: 0.5,
                      }}
                    />
                  ))}
                </div>
              )}
              <div className="relative flex h-full items-center gap-1 px-1.5">
                <Mic className="h-2.5 w-2.5 shrink-0" />
                <span className="truncate">{clip.label}</span>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteClip(clip.id);
                  }}
                  className="ml-auto hidden shrink-0 items-center justify-center rounded-full hover:bg-red-500/20 group-hover:flex"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            </div>
          );
        }),
      )}

      {hasLive && (
        <LiveRecordingClip
          liveFrom={liveRecordingFrom}
          totalFrames={totalFrames}
          timelineWidth={timelineWidth}
          rowIndex={rows.length}
          recDurationFrames={recDurationFrames}
        />
      )}

      {clips.length > 0 &&
        !isRecording &&
        (() => {
          const lastRow = rows[rows.length - 1];
          const lastClip = lastRow[lastRow.length - 1];
          const addLeftPx =
            frameToPx(
              lastClip.from + lastClip.durationFrames,
              totalFrames,
              timelineWidth,
            ) + 4;
          return (
            <button
              onClick={onClickAdd}
              className="absolute flex h-5 cursor-pointer items-center gap-1 rounded-md border border-dashed border-black/20 px-2 text-[10px] text-ink-3 transition-colors hover:border-black/40 hover:text-ink-2"
              style={{
                top: (rows.length - 1) * VO_ROW_HEIGHT + 5,
                left: addLeftPx,
              }}
            >
              <Plus className="h-2.5 w-2.5" />
              Add
            </button>
          );
        })()}
    </div>
  );
};

export const VoiceoverTrack: React.FC<{
  clips: VoiceoverClip[];
  totalFrames: number;
  onClickAdd: () => void;
  onDeleteClip: (id: string) => void;
  onSelectClip: (id: string) => void;
  isRecording: boolean;
  liveRecordingFrom: number | null;
  recDurationFrames: number;
  timelineWidth: number;
  sideOnly?: boolean;
  contentOnly?: boolean;
  muted: boolean;
  onToggleMute: () => void;
}> = ({
  clips,
  totalFrames,
  onClickAdd,
  onDeleteClip,
  onSelectClip,
  isRecording,
  liveRecordingFrom,
  recDurationFrames,
  timelineWidth,
  sideOnly,
  contentOnly,
  muted,
  onToggleMute,
}) => {
  const rows = useMemo(() => computeClipRows(clips), [clips]);
  const hasLive = isRecording && liveRecordingFrom !== null;
  const rowCount = Math.max(rows.length + (hasLive ? 1 : 0), 1);
  const trackHeight = rowCount * VO_ROW_HEIGHT + VO_TRACK_PADDING;

  if (sideOnly) {
    return (
      <div onPointerDown={(e) => e.stopPropagation()}>
        <VoiceoverTrackSidePanel
          trackHeight={trackHeight}
          muted={muted}
          onToggleMute={onToggleMute}
        />
      </div>
    );
  }

  if (contentOnly) {
    return (
      <div
        onPointerDown={(e) => e.stopPropagation()}
        style={{
          paddingLeft: TIMELINE_HORIZONTAL_PADDING,
          paddingRight: TIMELINE_HORIZONTAL_PADDING,
          width: timelineWidth + TIMELINE_HORIZONTAL_PADDING * 2,
        }}
      >
        <VoiceoverTrackContent
          clips={clips}
          totalFrames={totalFrames}
          timelineWidth={timelineWidth}
          onClickAdd={onClickAdd}
          onDeleteClip={onDeleteClip}
          onSelectClip={onSelectClip}
          isRecording={isRecording}
          liveRecordingFrom={liveRecordingFrom}
          recDurationFrames={recDurationFrames}
        />
      </div>
    );
  }

  return (
    <div className="flex w-full" onPointerDown={(e) => e.stopPropagation()}>
      <VoiceoverTrackSidePanel
        trackHeight={trackHeight}
        muted={muted}
        onToggleMute={onToggleMute}
      />
      <VoiceoverTrackContent
        clips={clips}
        totalFrames={totalFrames}
        timelineWidth={timelineWidth}
        onClickAdd={onClickAdd}
        onDeleteClip={onDeleteClip}
        onSelectClip={onSelectClip}
        isRecording={isRecording}
        liveRecordingFrom={liveRecordingFrom}
        recDurationFrames={recDurationFrames}
      />
    </div>
  );
};
