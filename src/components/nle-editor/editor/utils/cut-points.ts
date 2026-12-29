import { EditorStarterItem } from "../items/item-type";
import { TrackType } from "../state/types";
import { getMainTrackIndex } from "./magnetic-timeline";

/** Every frame where a main-track clip starts or ends, sorted, no repeats. */
export const getMainTrackCutFrames = (
  tracks: TrackType[],
  items: Record<string, EditorStarterItem>,
): number[] => {
  const mainTrack = tracks[getMainTrackIndex(tracks)];
  const frames = new Set<number>();
  for (const id of mainTrack?.items ?? []) {
    const item = items[id];
    if (item) {
      frames.add(item.from);
      frames.add(item.from + item.durationInFrames);
    }
  }
  return [...frames].sort((a, b) => a - b);
};

/** The nearest cut strictly before or after `frame`, or null at the ends. */
export const getAdjacentCutFrame = (
  cuts: number[],
  frame: number,
  direction: "previous" | "next",
): number | null => {
  if (direction === "next") {
    return cuts.find((cut) => cut > frame) ?? null;
  }
  for (let i = cuts.length - 1; i >= 0; i--) {
    if (cuts[i] < frame) {
      return cuts[i];
    }
  }
  return null;
};
