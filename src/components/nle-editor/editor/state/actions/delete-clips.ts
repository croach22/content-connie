import {
  getMainTrackIndex,
  isMagnetic,
  sortTracksByFrom,
} from "../../utils/magnetic-timeline";
import { getLinkage, getLinkedFollowerIds } from "../../utils/linking";
import { removeEmptyTracks } from "../../utils/remove-empty-tracks";
import { removeTimeRange } from "../../utils/ripple-edit";
import { EditorState } from "../types";
import { removeItems } from "./remove-items";

/**
 * Delete as the editor means it. A V1 clip takes its linked items with it
 * (Linkage), and its time while V1 is magnetic or when `ripple` asks; `ripple`
 * on any other clip closes the gap on its own track. Otherwise it leaves a gap.
 */
export const deleteClips = (
  state: EditorState,
  ids: string[],
  { ripple = false }: { ripple?: boolean } = {},
): EditorState => {
  const { tracks, items } = state.undoableState;
  const asked = ids.filter((id) => items[id]);
  if (asked.length === 0) {
    return state;
  }

  const primaryIds = tracks[getMainTrackIndex(tracks)]?.items ?? [];
  const primaryDoomed = asked
    .filter((id) => primaryIds.includes(id))
    .map((id) => items[id])
    // Right to left, so each earlier range is still where it was.
    .sort((a, b) => b.from - a.from);

  // Read before anything is removed: the rule needs the clips still in place.
  const { absoluteIds } = getLinkage(state);
  const doomed = [
    ...new Set([
      ...asked,
      ...getLinkedFollowerIds(
        state,
        primaryDoomed.map((clip) => clip.id),
      ),
    ]),
  ];

  let next = removeItems(state, doomed);

  if (
    primaryDoomed.length > 0 &&
    (ripple || isMagnetic(state.undoableState))
  ) {
    for (const clip of primaryDoomed) {
      const linked = clip.linkId
        ? Object.values(items).filter((item) => item.linkId === clip.linkId)
        : [];

      next = removeTimeRange({
        state: next,
        start: clip.from,
        end: clip.from + clip.durationInFrames,
        cutThroughIds: new Set(linked.map((item) => item.id)),
        absoluteIds,
      });
    }
  } else if (ripple) {
    const shifted = { ...next.undoableState.items };

    for (const track of tracks) {
      const removedHere = track.items
        .filter((id) => doomed.includes(id))
        .map((id) => items[id])
        .sort((a, b) => b.from - a.from);

      for (const clip of removedHere) {
        const clipEnd = clip.from + clip.durationInFrames;
        for (const id of track.items) {
          const other = shifted[id];
          if (other && other.from >= clipEnd) {
            shifted[id] = {
              ...other,
              from: other.from - clip.durationInFrames,
            };
          }
        }
      }
    }

    next = {
      ...next,
      undoableState: { ...next.undoableState, items: shifted },
    };
  }

  const sorted = sortTracksByFrom(next);

  return {
    ...sorted,
    undoableState: {
      ...sorted.undoableState,
      tracks: removeEmptyTracks(sorted.undoableState.tracks),
    },
  };
};
