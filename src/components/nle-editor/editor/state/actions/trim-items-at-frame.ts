import {
  getMainTrackIndex,
  isMagnetic,
  sortTracksByFrom,
} from "../../utils/magnetic-timeline";
import { getLinkage } from "../../utils/linking";
import { removeTimeRange } from "../../utils/ripple-edit";
import { trimItemEnd, trimItemStart } from "../../utils/trim-item";
import { EditorState } from "../types";

/**
 * Q and W: cut the clips under the playhead back to it, from the left or the right.
 * Under a magnetic V1 clip the cut time leaves every track, so the timeline closes
 * up in sync; anything else is trimmed where it stands and leaves a gap.
 */
export const trimItemsAtFrame = ({
  state,
  frame,
  direction,
  itemIds,
}: {
  state: EditorState;
  frame: number;
  direction: "left" | "right";
  itemIds: string[];
}): EditorState => {
  const cut = Math.max(0, Math.round(frame));
  const { fps, tracks } = state.undoableState;
  const before = state.undoableState.items;

  const ids = itemIds.filter((id) => {
    const item = before[id];
    return item && cut > item.from && cut < item.from + item.durationInFrames;
  });

  if (ids.length === 0) {
    return state;
  }

  const items = { ...before };
  for (const id of ids) {
    const trim = direction === "left" ? trimItemStart : trimItemEnd;
    items[id] = trim({ item: before[id], frame: cut, fps }) ?? before[id];
  }

  let next: EditorState = {
    ...state,
    undoableState: { ...state.undoableState, items },
  };

  if (isMagnetic(state.undoableState)) {
    const primaryIds = tracks[getMainTrackIndex(tracks)]?.items ?? [];
    const { absoluteIds } = getLinkage(state);

    for (const id of ids.filter((trimmedId) => primaryIds.includes(trimmedId))) {
      const clip = before[id];
      const linked = clip.linkId
        ? Object.values(before).filter((item) => item.linkId === clip.linkId)
        : [];

      next = removeTimeRange({
        state: next,
        start: direction === "left" ? clip.from : cut,
        end: direction === "left" ? cut : clip.from + clip.durationInFrames,
        cutThroughIds: new Set(linked.map((item) => item.id)),
        absoluteIds,
      });
    }
  }

  return sortTracksByFrom(next);
};

/**
 * Where the playhead belongs after Q. A rippling V1 clip keeps its start, so the
 * cut lands there and the playhead has to follow it or it is left mid-clip.
 */
export const getPlayheadAfterTrim = ({
  state,
  frame,
  direction,
  itemIds,
}: {
  state: EditorState;
  frame: number;
  direction: "left" | "right";
  itemIds: string[];
}): number | null => {
  if (direction !== "left" || !isMagnetic(state.undoableState)) {
    return null;
  }

  const cut = Math.max(0, Math.round(frame));
  const { tracks, items } = state.undoableState;
  const primaryIds = tracks[getMainTrackIndex(tracks)]?.items ?? [];

  for (const id of itemIds) {
    const item = items[id];
    if (
      item &&
      primaryIds.includes(id) &&
      cut > item.from &&
      cut < item.from + item.durationInFrames
    ) {
      return item.from;
    }
  }

  return null;
};
