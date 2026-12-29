import type { UndoableState } from "../state/types";
import { getMainTrackIndex } from "./magnetic-timeline";
import { isAudioTrack } from "../tracks/track-kinds";

// Overlay items that run exactly one frame into the next item on their track are
// rounding (the backend's caption writer rounds each page's start and length
// separately). Left alone, the next ripple's ensureNoTrackCollisions re-deals the
// overlapping item onto another track. Applied when a timeline is loaded; real
// overlaps (more than one frame) are untouched.

const ROUNDING_FRAMES = 1;

export const trimRoundingOverlaps = (state: UndoableState): UndoableState => {
  const mainIndex = getMainTrackIndex(state.tracks);
  let items: UndoableState["items"] | null = null;

  state.tracks.forEach((track, index) => {
    if (index === mainIndex || isAudioTrack(track)) return;
    const sorted = track.items
      .map((id) => (items ?? state.items)[id])
      .filter(Boolean)
      .sort((a, b) => a.from - b.from);
    for (let k = 0; k < sorted.length - 1; k++) {
      const current = sorted[k];
      const next = sorted[k + 1];
      const overlap = current.from + current.durationInFrames - next.from;
      if (overlap <= 0 || overlap > ROUNDING_FRAMES) continue;
      const durationInFrames = next.from - current.from;
      if (durationInFrames <= 0) continue;
      items ??= { ...state.items };
      items[current.id] = { ...current, durationInFrames };
    }
  });

  return items ? { ...state, items } : state;
};
