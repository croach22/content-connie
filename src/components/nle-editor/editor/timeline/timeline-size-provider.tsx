import React, { createContext, useMemo } from "react";
import { FRAME_WIDTH_AT_MAX_ZOOM, MAX_TIMELINE_WIDTH } from "../constants";
import { getVisibleFrames } from "../utils/get-visible-frames";
import { useFps, useTimelineContext } from "../utils/use-context";
import { useTimelineZoom } from "./utils/use-timeline-zoom";

interface TimelineSizeState {
  timelineWidth: number | null;
  containerWidth: number | null;
  maxZoom: number;
  zoomStep: number;
}

export const TimelineSizeContext = createContext<TimelineSizeState>({
  timelineWidth: null,
  containerWidth: null,
  maxZoom: 1,
  zoomStep: 0.1,
});

type TimelineSizeProviderProps = {
  children: React.ReactNode;
  containerWidth: number | null;
};

// How far the timeline can stretch past "fit": until one frame is
// FRAME_WIDTH_AT_MAX_ZOOM px wide, or the timeline hits MAX_TIMELINE_WIDTH.
// Pure so it can be checked without a browser.
export const getMaxZoomMultiplier = ({
  containerWidth,
  durationInFrames,
  fps,
}: {
  containerWidth: number;
  durationInFrames: number;
  fps: number;
}) => {
  const visibleFrames = getVisibleFrames({
    fps,
    totalDurationInFrames: durationInFrames,
  });
  const forSingleFrames =
    (FRAME_WIDTH_AT_MAX_ZOOM * visibleFrames) / containerWidth;

  return Math.max(
    1,
    Math.min(MAX_TIMELINE_WIDTH / containerWidth, forSingleFrames),
  );
};

// zoom 0 = fit to window, 1 = max. Exponential, so every step scales the
// timeline by the same factor however long it is.
export const getZoomMultiplier = ({
  durationInFrames,
  fps,
  zoom,
  containerWidth,
}: {
  durationInFrames: number;
  fps: number;
  zoom: number;
  containerWidth: number;
}) => {
  const maxMultiplier = getMaxZoomMultiplier({
    containerWidth,
    durationInFrames,
    fps,
  });

  return maxMultiplier ** Math.min(1, Math.max(0, zoom));
};

const MAX_ZOOM = 1;
const ZOOM_STEP = 0.05;

const calculateTimelineWidth = ({
  timelineContainerWidth,
  zoom,
  durationInFrames,
  fps,
}: {
  timelineContainerWidth: number;
  zoom: number;
  durationInFrames: number;
  fps: number;
}) => {
  return (
    timelineContainerWidth *
    getZoomMultiplier({
      durationInFrames,
      fps,
      zoom,
      containerWidth: timelineContainerWidth,
    })
  );
};

export const TimelineSizeProvider = ({
  children,
  containerWidth,
}: TimelineSizeProviderProps) => {
  const { zoom } = useTimelineZoom();
  const { durationInFrames } = useTimelineContext();
  const { fps } = useFps();

  const value = useMemo(() => {
    if (containerWidth === null) {
      return {
        timelineWidth: null,
        containerWidth: null,
        maxZoom: 1,
        zoomStep: 0.1,
      };
    }

    const timelineWidth = calculateTimelineWidth({
      timelineContainerWidth: containerWidth,
      zoom,
      durationInFrames,
      fps,
    });

    return {
      timelineWidth,
      containerWidth,
      maxZoom: MAX_ZOOM,
      zoomStep: ZOOM_STEP,
    };
  }, [containerWidth, zoom, durationInFrames, fps]);

  return (
    <TimelineSizeContext.Provider value={value}>
      {children}
    </TimelineSizeContext.Provider>
  );
};
