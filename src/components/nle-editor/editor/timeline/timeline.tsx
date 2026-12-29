import { PlayerRef } from "@remotion/player";

import React, { useEffect, useMemo } from "react";
import {
  MAX_AUTOSCROLL_SPEED,
  MIN_TIMELINE_ZOOM,
  scrollbarStyle,
} from "../constants";
import { DraggingTimelineItems } from "../drag-overlay";
import { DropHandler } from "../drop-handler";
import {
  FEATURE_BACKSPACE_TO_DELETE,
  FEATURE_DUPLICATE_LAYERS,
  FEATURE_FOLLOW_PLAYHEAD_WHILE_PLAYING,
  FEATURE_MAX_TRIM_INDICATORS,
  FEATURE_SAVE_BUTTON,
  FEATURE_SELECT_ALL_SHORTCUT,
  FEATURE_SPLIT_ITEM,
  FEATURE_SNAPPING_SHORTCUT,
  FEATURE_TIMELINE_SNAPPING,
} from "../flags";
import { BackspaceToDelete } from "../keyboard-shortcuts/backspace-to-delete";
import { CopyPasteLayers } from "../keyboard-shortcuts/copy-paste-layers";
import { DuplicateLayers } from "../keyboard-shortcuts/duplicate-layers";
import { NavigationShortcuts } from "../keyboard-shortcuts/navigation-shortcuts";
import { SaveShortcut } from "../keyboard-shortcuts/save-shortcut";
import { SelectAllShortcut } from "../keyboard-shortcuts/select-all-shortcut";
import { SplitTrimShortcuts } from "../keyboard-shortcuts/split-trim-shortcuts";
import { SnappingShortcut } from "../keyboard-shortcuts/snapping-shortcut";
import { SpaceToPlayPause } from "../keyboard-shortcuts/space-to-play-pause";
import { UndoRedo } from "../keyboard-shortcuts/undo-redo";
import { MarqueeSelection } from "../marquee-selection";
import { getVisibleFrames } from "../utils/get-visible-frames";
import { useTimelineMarqueeSelectionAndSeek } from "../utils/marquee-selection/use-timeline-marquee-selection-and-seek";
import {
  timelineRightSide,
  timelineScrollContainerRef,
} from "../utils/restore-scroll-after-zoom";
import {
  useActiveTimelineSnap,
  useAllItems,
  useDimensions,
  useFps,
  useTimelineContext,
  useTimelineHeight,
  useTracks,
} from "../utils/use-context";
import { useTimelineContainerAutoScroll } from "../utils/use-timeline-container-auto-scroll";
import { useDragPreview } from "./drag-preview-provider";
import { LinkageTie } from "./linkage-tie";
import { Playhead } from "./playhead";
import { TimelineSnapIndicators } from "./snap-indicator/timeline-snap-indicators";
import { TICKS_HEIGHT } from "./ticks/constants";
import { TimelineTicks } from "./ticks/ticks";
import { TimelineBackground } from "./timeline-background/timeline-background";
import { TimelineMaxTrimIndicators } from "./timeline-item/timeline-max-trim-indicators/timeline-max-trim-indicators";
import { TimelineFollowPlayheadWhilePlaying } from "./timeline-scroll-while-playing";
import { TimelineScrollableContainer } from "./timeline-scrollable-container";
import { SidePanel } from "./timeline-side-panel/timeline-side-panel";
import { TimelineTracks } from "./timeline-tracks";
import { TimelineUnderlayPreviews } from "./timeline-underlay-previews";
import { FEATURE_VOICEOVER } from "../flags";
import { VoiceoverTrackOverlay } from "../voiceover/voiceover-track-overlay";
import { applyNewPositionsToState } from "./utils/drag/apply-new-positions-to-state";
import { getTracksHeight } from "./utils/drag/calculate-track-heights";
import { remainOriginalTrackHeights } from "./utils/drag/remain-original-track-heights";
import { useTimelineSize } from "./utils/use-timeline-size";
import { useTimelineZoom } from "./utils/use-timeline-zoom";
import { DotLoader } from "@/components/loader/dotLoader";
import { TrackType } from "../state/types";
import { CommentPins, CommentShortcut } from "@/local/comments";

/** Floor for the fitted panel height, so an empty timeline is still grabbable. */
const MIN_TRACKS_AREA_HEIGHT = 90;
/** Room for the always-on horizontal scrollbar, which otherwise hides the bottom row. */
const H_SCROLLBAR_ALLOWANCE = 14;

export const Timeline = ({
  playerRef,
  isRefreshing = false,
}: {
  playerRef: React.RefObject<PlayerRef | null>;
  isRefreshing?: boolean;
}) => {
  const { durationInFrames } = useTimelineContext();
  const { tracks: tracksInState } = useTracks();
  const { compositionHeight, compositionWidth } = useDimensions();
  const { fps } = useFps();
  const { items: itemsInState } = useAllItems();
  const { activeSnapPoint } = useActiveTimelineSnap();

  const visibleFrames = getVisibleFrames({
    fps,
    totalDurationInFrames: durationInFrames,
  });

  const previewState = useDragPreview();

  const timelineHeight = useTimelineHeight();

  const containerStyles = useMemo<React.CSSProperties>(
    () => ({
      ...scrollbarStyle,
    }),
    [],
  );

  // If the user drag would result in a new track being created between two tracks,
  // we only preview it with a line, not a new track since that could result in flickering.
  const previewsTrackInsertionInbetween = useMemo(() => {
    if (!previewState) {
      return false;
    }

    return previewState.trackInsertions?.type === "between";
  }, [previewState]);

  const isExternalPreview = useMemo(() => {
    if (!previewState) {
      return false;
    }

    return previewState.positions.some((pos) => !itemsInState[pos.id]);
  }, [previewState, itemsInState]);

  const { tracks, items } = useMemo(() => {
    if (!previewState) {
      return { tracks: tracksInState, items: itemsInState };
    }

    if (isExternalPreview || previewsTrackInsertionInbetween) {
      return {
        tracks: tracksInState,
        items: itemsInState,
      };
    }

    return applyNewPositionsToState({
      prevTracks: tracksInState,
      dragPreview: previewState,
      prevItems: itemsInState,
      shouldRemoveEmptyTracks: false,
    });
  }, [
    tracksInState,
    previewState,
    itemsInState,
    isExternalPreview,
    previewsTrackInsertionInbetween,
  ]);

  const tracksForLayout = useMemo(() => {
    if (!previewState || !isExternalPreview || !previewState.trackInsertions) {
      return tracks;
    }

    const placeholderTrack: TrackType = {
      id: `external-preview-track-${previewState.itemsBeingDragged[0]}`,
      items: [],
      hidden: false,
      muted: false,
    };

    const insert = previewState.trackInsertions;
    if (insert.type === "between") {
      return tracks;
    }

    if (insert.type === "top") {
      return [placeholderTrack, ...tracks];
    }

    if (insert.type === "bottom") {
      return [...tracks, placeholderTrack];
    }

    return tracks;
  }, [isExternalPreview, previewState, tracks]);

  const tracksAndLayout = useMemo(() => {
    return remainOriginalTrackHeights({
      originalTracks: tracksInState,
      originalItems: itemsInState,
      newTracks: tracksForLayout,
      newItems: items,
    });
  }, [tracksForLayout, items, tracksInState, itemsInState]);

  const tracksHeight = useMemo(() => {
    return getTracksHeight({ tracks: tracksAndLayout });
  }, [tracksAndLayout]);

  /**
   * The height the panel actually takes.
   *
   * `timelineHeight` is what the user dragged the resizer to, and the panel used
   * to be exactly that tall whether or not there were enough tracks to fill it —
   * so a short timeline left a band of dead space under the last row. Capping it
   * at the content means the panel never reserves room it has nothing to put in.
   * Once the tracks outgrow the dragged height this is a no-op and the timeline
   * scrolls, exactly as before.
   */
  const effectiveTimelineHeight = useMemo(
    () =>
      Math.min(timelineHeight, Math.max(tracksHeight, MIN_TRACKS_AREA_HEIGHT)),
    [timelineHeight, tracksHeight],
  );

  const styles = useMemo(
    () => ({
      minHeight: effectiveTimelineHeight + TICKS_HEIGHT,
      height: tracksHeight + TICKS_HEIGHT,
    }),
    [tracksHeight, effectiveTimelineHeight],
  );

  const style = useMemo<React.CSSProperties>(
    () => ({
      height: effectiveTimelineHeight + TICKS_HEIGHT + H_SCROLLBAR_ALLOWANCE,
    }),
    [effectiveTimelineHeight],
  );

  const { timelineWidth, maxZoom, zoomStep } = useTimelineSize();
  const { setZoom } = useTimelineZoom();

  const {
    onPointerDown: onPointerDownEmptySpace,
    rect,
    isDragging: isDraggingMarqueeSelection,
  } = useTimelineMarqueeSelectionAndSeek({
    playerRef,
    timelineWidth,
    timelineScrollableHeight: tracksHeight + TICKS_HEIGHT,
    visibleFrames,
  });

  useTimelineContainerAutoScroll({
    isDragging: isDraggingMarqueeSelection,
    edgeThreshold: 10,
    maxScrollSpeed: MAX_AUTOSCROLL_SPEED,
  });

  const inbetweenTrackIndicators = useMemo(() => {
    if (!previewState) {
      return null;
    }

    if (previewState.trackInsertions?.type !== "between") {
      return null;
    }

    return previewState.trackInsertions.trackIndex;
  }, [previewState]);

  const snapPoint = previewState?.snapPoint ?? activeSnapPoint;

  useEffect(() => {
    const container = timelineScrollContainerRef.current;
    if (!container) {
      return;
    }

    const onWheel = (event: WheelEvent) => {
      if (!event.metaKey && !event.ctrlKey) {
        return;
      }

      if (!container.contains(event.target as Node)) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();

      const rawDelta =
        Math.abs(event.deltaY) > Math.abs(event.deltaX)
          ? event.deltaY
          : event.deltaX;

      if (rawDelta === 0) {
        return;
      }

      setZoom((prev) => {
        const deltaScale =
          event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 100 : 1;
        const delta = rawDelta * deltaScale;
        const normalizedDelta = Math.abs(delta) < 1 ? delta : delta / 100;
        const zoomDelta = normalizedDelta * zoomStep;
        return Math.min(maxZoom, Math.max(MIN_TIMELINE_ZOOM, prev - zoomDelta));
      });
    };

    container.addEventListener("wheel", onWheel, { passive: false });

    return () => {
      container.removeEventListener("wheel", onWheel);
    };
  }, [maxZoom, setZoom, timelineWidth, zoomStep]);

  return (
    <>
      <div
        className={"bg-editor-starter-bg relative h-full w-full select-none"}
        style={style}
      >
        <DropHandler
          playerRef={playerRef}
          compositionHeight={compositionHeight}
          compositionWidth={compositionWidth}
          context="timeline"
        >
          <div
            className="flex h-full min-h-0 w-full overflow-x-scroll overflow-y-auto"
            style={containerStyles}
            ref={timelineScrollContainerRef}
            onPointerDown={onPointerDownEmptySpace}
          >
            {timelineWidth !== null ? (
              <>
                {/* No wrapper here on purpose. SidePanel's root is
                    `sticky left-0`, and a sticky element can only travel within
                    its parent's box — wrapping it in a element exactly its own
                    width gave it nowhere to go, so the track labels scrolled
                    away horizontally with everything else. As a direct child of
                    the scroll container its parent is the full scrollable width,
                    which is what sticky needs. */}
                <SidePanel
                  tracks={tracksAndLayout}
                  inbetweenTrackDropTrackIndex={inbetweenTrackIndicators}
                  panelHeight={effectiveTimelineHeight}
                />
                <div className="flex flex-col">
                  <div
                    style={styles}
                    ref={timelineRightSide}
                    className="relative"
                  >
                    <TimelineTicks
                      visibleFrames={visibleFrames}
                      timelineWidth={timelineWidth}
                    />
                    <CommentPins
                      playerRef={playerRef}
                      visibleFrames={visibleFrames}
                      timelineWidth={timelineWidth}
                    />
                    <TimelineScrollableContainer
                      timelineWidth={timelineWidth}
                      panelHeight={effectiveTimelineHeight}
                    >
                      <TimelineBackground
                        tracks={tracksAndLayout}
                        timelineWidth={timelineWidth}
                        inbetweenTrackDropTrackIndex={inbetweenTrackIndicators}
                      />
                      <TimelineTracks
                        tracks={tracksAndLayout}
                        visibleFrames={visibleFrames}
                        playerRef={playerRef}
                      />
                      <LinkageTie
                        tracks={tracksAndLayout}
                        visibleFrames={visibleFrames}
                        timelineWidth={timelineWidth}
                      />
                      {previewState && !previewsTrackInsertionInbetween ? (
                        <TimelineUnderlayPreviews
                          timelineWidth={timelineWidth}
                          simulatedTracks={tracksAndLayout}
                          previewState={previewState}
                        />
                      ) : null}
                      {FEATURE_MAX_TRIM_INDICATORS ? (
                        <TimelineMaxTrimIndicators
                          timelineWidth={timelineWidth}
                        />
                      ) : null}
                    </TimelineScrollableContainer>
                    {FEATURE_VOICEOVER && (
                      <VoiceoverTrackOverlay
                        tracksAndLayout={tracksAndLayout}
                        visibleFrames={visibleFrames}
                        timelineWidth={timelineWidth}
                      />
                    )}
                    {/* Outside the tracks box so the guide runs the full
                        height, ruler included. */}
                    {FEATURE_TIMELINE_SNAPPING && snapPoint ? (
                      <TimelineSnapIndicators
                        timelineWidth={timelineWidth}
                        activeSnapPoint={snapPoint}
                      />
                    ) : null}
                    <Playhead
                      visibleFrames={visibleFrames}
                      playerRef={playerRef}
                      height={tracksHeight}
                      timelineWidth={timelineWidth}
                      durationInFrames={durationInFrames}
                    />
                    {rect ? <MarqueeSelection selection={rect} /> : null}
                  </div>
                </div>
              </>
            ) : null}
          </div>
        </DropHandler>
        {isRefreshing && (
          <div className="absolute inset-0 bg-white/80 backdrop-blur-sm z-50 flex items-center justify-center">
            <div className="flex flex-col items-center gap-4">
              <DotLoader />
              <span className="text-ink text-sm font-medium">
                Updating timeline...
              </span>
            </div>
          </div>
        )}
      </div>
      <SpaceToPlayPause playerRef={playerRef} />
      <CommentShortcut playerRef={playerRef} />
      <NavigationShortcuts playerRef={playerRef} />
      {FEATURE_BACKSPACE_TO_DELETE && <BackspaceToDelete />}
      {FEATURE_DUPLICATE_LAYERS && <DuplicateLayers />}
      <UndoRedo />
      {FEATURE_SAVE_BUTTON && <SaveShortcut />}
      <CopyPasteLayers playerRef={playerRef} />
      {FEATURE_SELECT_ALL_SHORTCUT && <SelectAllShortcut />}
      {FEATURE_SPLIT_ITEM && <SplitTrimShortcuts playerRef={playerRef} />}
      {FEATURE_TIMELINE_SNAPPING && FEATURE_SNAPPING_SHORTCUT && (
        <SnappingShortcut />
      )}
      <DraggingTimelineItems />
      {FEATURE_FOLLOW_PLAYHEAD_WHILE_PLAYING ? (
        <TimelineFollowPlayheadWhilePlaying
          playerRef={playerRef}
          timelineWidth={timelineWidth}
          visibleFrames={visibleFrames}
        />
      ) : null}
    </>
  );
};
