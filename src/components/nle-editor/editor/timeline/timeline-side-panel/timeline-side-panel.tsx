import { memo, useMemo } from "react";
import { TIMELINE_TRACKS_TOP_PADDING } from "../../constants";
import { TRACK_DIVIDER_HEIGHT } from "../../state/items";
import { isARollTrack, labelForTrack } from "../../tracks/track-kinds";
import { clsx } from "../../utils/clsx";
import { sidePanelRef } from "../../utils/restore-scroll-after-zoom";
import { useAllItems, useTimelineHeight } from "../../utils/use-context";
import { Z_INDEX_SIDE_PANEL } from "../../z-indices";
import { TICKS_HEIGHT } from "../ticks/constants";
import {
  getTracksHeight,
  TimelineTrackAndLayout,
} from "../utils/drag/calculate-track-heights";
import { TrackHeader } from "./timeline-track-header";

export const SIDE_PANEL_WIDTH = 152;

export const SidePanel: React.FC<{
  tracks: TimelineTrackAndLayout[];
  inbetweenTrackDropTrackIndex: number | null;
  /** Fitted panel height from `Timeline` — see `effectiveTimelineHeight`. */
  panelHeight?: number;
}> = memo(
  ({ tracks: tracksAndLayout, inbetweenTrackDropTrackIndex, panelHeight }) => {
    const sidePanelStyle = useMemo(
      () => ({
        minWidth: SIDE_PANEL_WIDTH,
        zIndex: Z_INDEX_SIDE_PANEL,
      }),
      [],
    );

    const contextTimelineHeight = useTimelineHeight();
    const { items } = useAllItems();
    const timelineHeight = panelHeight ?? contextTimelineHeight;

    const trackHeadersStyle = useMemo(
      () => ({
        minHeight: timelineHeight + TICKS_HEIGHT,
        height: getTracksHeight({ tracks: tracksAndLayout }) + TICKS_HEIGHT,
        paddingTop:
          TICKS_HEIGHT +
          (tracksAndLayout[0]?.top ?? TIMELINE_TRACKS_TOP_PADDING),
      }),
      [tracksAndLayout, timelineHeight],
    );

    const patchStyle = useMemo(() => {
      return {
        height: TICKS_HEIGHT,
        width: SIDE_PANEL_WIDTH - 1,
        zIndex: Z_INDEX_SIDE_PANEL,
      };
    }, []);

    const trackBorder = useMemo(() => {
      return {
        borderBottomWidth: TRACK_DIVIDER_HEIGHT,
      };
    }, []);

    // Index of the A-Roll track (the magnetic primary). Used for the
    // "isMain" styling on the track header.
    const aRollTrackIndex = useMemo(() => {
      return tracksAndLayout.findIndex((t) => isARollTrack(t.track));
    }, [tracksAndLayout]);

    return (
      <>
        <div
          ref={sidePanelRef}
          className="bg-editor-starter-bg sticky left-0 flex h-full shrink-0 flex-col"
          style={sidePanelStyle}
        >
          <div
            id="track-headers"
            className="border-editor-starter-border sticky left-0 flex w-full shrink-0 flex-col border-r-[1px]"
            style={trackHeadersStyle}
          >
            {tracksAndLayout.map((trackAndLayout, idx) => (
              <div
                className={clsx(
                  "flex w-full select-none",
                  inbetweenTrackDropTrackIndex !== null &&
                    idx === inbetweenTrackDropTrackIndex - 1
                    ? "border-editor-starter-accent"
                    : // Keep in step with the gutter (timeline-gutter.tsx) so a
                      // row divider is one continuous line across the panel seam.
                      "border-black/[0.07]",
                )}
                key={trackAndLayout.track.id}
                style={trackBorder}
              >
                <TrackHeader
                  name={labelForTrack(trackAndLayout.track, items, tracksAndLayout.map((t) => t.track))}
                  isMain={idx === aRollTrackIndex}
                  trackAndLayout={trackAndLayout}
                />
              </div>
            ))}
          </div>
        </div>
        <div
          style={patchStyle}
          className="bg-editor-starter-panel absolute top-0 left-0"
        />
      </>
    );
  },
);

SidePanel.displayName = "SidePanel";
