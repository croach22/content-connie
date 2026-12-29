import { TrackType } from "../state/types";
import { isAudioKind, trackKindOf } from "../tracks/track-kinds";

/**
 * Remove tracks that have no items, with these exceptions:
 *
 *   - Tracks that contain at least one item are always kept.
 *   - The A-Roll track is always kept (it's the magnetic primary).
 *   - The FIRST track of each audio kind (voiceover, sounds, music) is
 *     always kept so the canonical audio rows stay visible. Overflow rows
 *     of the same kind can be removed when empty.
 *   - Legacy state with no `kind` field set falls back to keeping the last
 *     track (the historical "main" fallback).
 */
export const removeEmptyTracks = (tracks: TrackType[]): TrackType[] => {
  if (tracks.length === 0) {
    return tracks;
  }

  const seenAudioKinds = new Set<string>();
  // Walk the array forwards: the FIRST track of each audio kind we encounter
  // is the one we want to preserve, so subsequent empty rows of the same kind
  // can be culled.
  const firstAudioOfKindIndices = new Set<number>();
  for (let i = 0; i < tracks.length; i++) {
    const kind = trackKindOf(tracks[i]);
    if (isAudioKind(kind) && !seenAudioKinds.has(kind)) {
      seenAudioKinds.add(kind);
      firstAudioOfKindIndices.add(i);
    }
  }

  const lastIndex = tracks.length - 1;

  return tracks.filter((track, idx) => {
    if (track.items.length > 0) return true;
    const kind = trackKindOf(track);
    if (kind === "a-roll") return true;
    if (firstAudioOfKindIndices.has(idx)) return true;
    // Legacy fallback for state that hasn't been migrated yet — keep the last
    // row so the editor isn't left with zero tracks.
    if (track.kind == null && idx === lastIndex) return true;
    return false;
  });
};
