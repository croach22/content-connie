import { EditorStarterItem } from "../../items/item-type";
import type { EditorState, TrackType } from "../../state/types";
import { playheadFrameRef } from "../../utils/restore-scroll-after-zoom";

export type SnapPoint = {
  frame: number;
  type: "item-start" | "item-end" | "timeline-start" | "marker" | "playhead";
  /** Set for item edges only. */
  itemId?: string;
};

/**
 * Everything a dragged or trimmed edge can snap to: other items' edges, frame 0,
 * comment markers and the playhead. One point per frame, sorted; on a shared
 * frame the playhead wins so the guide can tint it.
 */
export const collectSnapPoints = ({
  tracks,
  items,
  excludeItemIds,
  playheadFrame = null,
  markerFrames = [],
}: {
  tracks: TrackType[];
  items: Record<string, EditorStarterItem>;
  excludeItemIds: string[];
  playheadFrame?: number | null;
  markerFrames?: number[];
}): SnapPoint[] => {
  const excluded = new Set(excludeItemIds);
  const byFrame = new Map<number, SnapPoint>();

  for (const track of tracks) {
    for (const itemId of track.items) {
      const item = items[itemId];
      if (!item || excluded.has(itemId)) {
        continue;
      }

      byFrame.set(item.from, { frame: item.from, type: "item-start", itemId });
      const end = item.from + item.durationInFrames;
      byFrame.set(end, { frame: end, type: "item-end", itemId });
    }
  }

  byFrame.set(0, { frame: 0, type: "timeline-start" });

  for (const frame of markerFrames) {
    if (Number.isFinite(frame) && frame >= 0) {
      byFrame.set(frame, { frame, type: "marker" });
    }
  }

  if (playheadFrame !== null && Number.isFinite(playheadFrame)) {
    byFrame.set(playheadFrame, { frame: playheadFrame, type: "playhead" });
  }

  return [...byFrame.values()].sort((a, b) => a.frame - b.frame);
};

/** Snap targets that are not item edges, read from the live editor state. */
export const getExtraSnapTargets = (state: EditorState) => ({
  playheadFrame: playheadFrameRef.current,
  markerFrames: (state.undoableState.comments ?? []).map((c) => c.frame),
});

/**
 * Finds the nearest snap point within the threshold
 */
export const findNearestSnapPoint = ({
  targetFrame,
  snapPoints,
  thresholdInFrames,
}: {
  targetFrame: number;
  snapPoints: SnapPoint[];
  thresholdInFrames: number;
}): SnapPoint | null => {
  if (snapPoints.length === 0) {
    return null;
  }

  // snapPoints are expected to be sorted by frame asc
  let lo = 0;
  let hi = snapPoints.length; // invariant: answer in [lo, hi)
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (snapPoints[mid].frame < targetFrame) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }

  // lo is the first index with frame >= targetFrame
  const candidates: SnapPoint[] = [];
  if (lo < snapPoints.length) {
    candidates.push(snapPoints[lo]);
  }
  if (lo - 1 >= 0) {
    candidates.push(snapPoints[lo - 1]);
  }

  let best: SnapPoint | null = null;
  let bestDist = thresholdInFrames;
  for (const c of candidates) {
    const d = Math.abs(c.frame - targetFrame);
    if (d <= bestDist) {
      bestDist = d;
      best = c;
    }
  }

  return best;
};

/**
 * Converts pixel threshold to frame threshold based on timeline zoom
 */
export const pixelsToFrames = ({
  pixels,
  timelineWidth,
  visibleFrames,
}: {
  pixels: number;
  timelineWidth: number;
  visibleFrames: number;
}): number => {
  const pixelsPerFrame = timelineWidth / visibleFrames;
  return Math.ceil(pixels / pixelsPerFrame);
};

/**
 * Applies snapping to a target frame position
 */
export const applySnapping = ({
  targetFrame,
  snapPoints,
  pixelThreshold,
  timelineWidth,
  visibleFrames,
  isSnappingEnabled,
}: {
  targetFrame: number;
  snapPoints: SnapPoint[];
  pixelThreshold: number;
  timelineWidth: number;
  visibleFrames: number;
  isSnappingEnabled: boolean;
}): {
  snappedFrame: number;
  activeSnapPoint: SnapPoint | null;
} => {
  if (!isSnappingEnabled || snapPoints.length === 0) {
    return {
      snappedFrame: targetFrame,
      activeSnapPoint: null,
    };
  }

  const thresholdInFrames = pixelsToFrames({
    pixels: pixelThreshold,
    timelineWidth,
    visibleFrames,
  });

  const nearestSnapPoint = findNearestSnapPoint({
    targetFrame,
    snapPoints,
    thresholdInFrames,
  });

  if (nearestSnapPoint) {
    return {
      snappedFrame: nearestSnapPoint.frame,
      activeSnapPoint: nearestSnapPoint,
    };
  }

  return {
    snappedFrame: targetFrame,
    activeSnapPoint: null,
  };
};

export type ItemEdge = {
  frame: number;
  type: "left" | "right";
  itemId: string;
};

/**
 * Finds the best snap point from multiple item edges
 */
export const findBestSnapForMultipleEdges = ({
  itemEdges,
  snapPoints,
  pixelThreshold,
  timelineWidth,
  visibleFrames,
  isSnappingEnabled,
}: {
  itemEdges: ItemEdge[];
  snapPoints: SnapPoint[];
  pixelThreshold: number;
  timelineWidth: number;
  visibleFrames: number;
  isSnappingEnabled: boolean;
}): {
  snapOffset: number | null;
  activeSnapPoint: SnapPoint | null;
  snappedEdge: ItemEdge | null;
} => {
  if (!isSnappingEnabled || snapPoints.length === 0 || itemEdges.length === 0) {
    return {
      snapOffset: null,
      activeSnapPoint: null,
      snappedEdge: null,
    };
  }

  const thresholdInFrames = pixelsToFrames({
    pixels: pixelThreshold,
    timelineWidth,
    visibleFrames,
  });

  let bestSnapPoint: SnapPoint | null = null;
  let bestEdge: (typeof itemEdges)[0] | null = null;
  let minDistance = thresholdInFrames + 1;

  // Check each edge against all snap points
  for (const edge of itemEdges) {
    const nearestSnapPoint = findNearestSnapPoint({
      targetFrame: edge.frame,
      snapPoints,
      thresholdInFrames,
    });

    if (nearestSnapPoint) {
      const distance = Math.abs(nearestSnapPoint.frame - edge.frame);
      if (distance < minDistance) {
        minDistance = distance;
        bestSnapPoint = nearestSnapPoint;
        bestEdge = edge;
      }
    }
  }

  if (bestSnapPoint && bestEdge) {
    const snapOffset = bestSnapPoint.frame - bestEdge.frame;
    return {
      snapOffset,
      activeSnapPoint: bestSnapPoint,
      snappedEdge: bestEdge,
    };
  }

  return {
    snapOffset: null,
    activeSnapPoint: null,
    snappedEdge: null,
  };
};
