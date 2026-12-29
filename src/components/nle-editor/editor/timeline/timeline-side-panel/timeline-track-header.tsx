import { useCallback, useMemo } from "react";
import { FEATURE_HIDE_TRACKS, FEATURE_MUTE_TRACKS } from "../../flags";
import { MIN_TRACK_HEIGHT, TRACK_PADDING } from "../../state/items";
import { useWriteContext } from "../../utils/use-context";
import { TimelineTrackAndLayout } from "../utils/drag/calculate-track-heights";
import { TimelineHideTrack } from "./timeline-hide-track";
import { TimelineMuteTrack } from "./timeline-mute-track";

export const TrackHeader = ({
  name,
  trackAndLayout,
  isMain = false,
}: {
  name: string;
  trackAndLayout: TimelineTrackAndLayout;
  isMain?: boolean;
}) => {
  const style = useMemo(() => {
    return {
      height: trackAndLayout.height,
    };
  }, [trackAndLayout]);

  const { setState } = useWriteContext();
  const trackId_ = trackAndLayout.track.id;

  const setHeight = useCallback(
    (height: number | undefined, commitToUndoStack: boolean) => {
      setState({
        update: (state) => ({
          ...state,
          undoableState: {
            ...state.undoableState,
            tracks: state.undoableState.tracks.map((t) => {
              if (t.id !== trackId_) return t;
              const { height: _old, ...rest } = t;
              return height === undefined ? rest : { ...rest, height };
            }),
          },
        }),
        commitToUndoStack,
      });
    },
    [setState, trackId_],
  );

  // Drag the bottom edge to resize the row; double-click returns it to the default.
  const onResizeStart = useCallback(
    (e: React.PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const startY = e.clientY;
      const startHeight = trackAndLayout.height - TRACK_PADDING;
      const heightAt = (y: number) =>
        Math.round(Math.max(MIN_TRACK_HEIGHT, Math.min(400, startHeight + y - startY)));
      const move = (ev: PointerEvent) => setHeight(heightAt(ev.clientY), false);
      const up = (ev: PointerEvent) => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        document.body.style.cursor = "";
        setHeight(heightAt(ev.clientY), true);
      };
      document.body.style.cursor = "row-resize";
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
    },
    [setHeight, trackAndLayout.height],
  );

  // "V2 · Captions" reads as a track id plus its label; the id keeps a fixed column.
  const [trackId, ...rest] = name.split(" · ");
  const label = rest.join(" · ");

  return (
    <div
      className="group bg-editor-starter-bg relative flex w-full shrink-0 items-center gap-1 pl-3 pr-1.5 text-[11px]"
      style={style}
      title={name}
    >
      <div
        className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
        data-main={isMain}
        data-testid={isMain ? "main-track-label" : undefined}
      >
        <span
          className={
            (label ? "w-5 shrink-0 tabular-nums " : "truncate ") +
            (isMain ? "font-semibold text-ink" : "font-semibold text-ink-2")
          }
        >
          {trackId}
        </span>
        {label ? (
          <span
            className={
              "truncate font-medium " +
              (isMain ? "text-ink" : "text-ink-3")
            }
          >
            {label}
          </span>
        ) : null}
      </div>
      <div className="flex shrink-0">
        {FEATURE_HIDE_TRACKS && (
          <TimelineHideTrack track={trackAndLayout.track} />
        )}
        {FEATURE_MUTE_TRACKS && (
          <TimelineMuteTrack track={trackAndLayout.track} />
        )}
      </div>
      <div
        className="absolute bottom-0 left-0 right-0 z-10 h-[5px] cursor-row-resize border-b border-transparent hover:border-b-2 hover:border-editor-starter-accent"
        onPointerDown={onResizeStart}
        onDoubleClick={(e) => {
          e.stopPropagation();
          setHeight(undefined, true);
        }}
        title="Drag to resize track · double-click to reset"
      />
    </div>
  );
};
