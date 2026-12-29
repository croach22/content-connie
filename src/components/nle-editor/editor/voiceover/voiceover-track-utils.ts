/**
 * The voiceover-specific helpers now live in `../tracks/track-kinds.ts`
 * as part of the typed-track system. This file re-exports the original API
 * so existing imports keep working.
 */
import { useMemo } from "react";

import { TrackType } from "../state/types";
import {
  ensureCanonicalTrackLayout,
  findAvailableAudioTrack,
  isVoiceoverTrack as isVoiceoverTrackImpl,
} from "../tracks/track-kinds";

export const VOICEOVER_TRACK_ID_PREFIX = "audio-voiceover-track";

export const isVoiceoverTrack = (track: TrackType): boolean =>
  isVoiceoverTrackImpl(track);

export const getVoiceoverTracks = (tracks: TrackType[]): TrackType[] =>
  tracks.filter(isVoiceoverTrack);

export const getNonVoiceoverTracks = (tracks: TrackType[]): TrackType[] =>
  tracks.filter((t) => !isVoiceoverTrack(t));

/**
 * @deprecated Use `ensureCanonicalTrackLayout` from `../tracks/track-kinds`.
 * Returns the existing voiceover track or appends one via the canonical
 * layout helper.
 */
export const ensureVoiceoverTrack = (
  tracks: TrackType[],
): { tracks: TrackType[]; trackIndex: number } => {
  const next = ensureCanonicalTrackLayout(tracks);
  const trackIndex = next.findIndex(isVoiceoverTrack);
  return { tracks: next, trackIndex };
};

/**
 * @deprecated Use `findAvailableAudioTrack(tracks, items, "voiceover", ...)`
 * from `../tracks/track-kinds`.
 */
export const findAvailableVoiceoverTrack = (
  tracks: TrackType[],
  items: Record<string, { from: number; durationInFrames: number }>,
  from: number,
  durationInFrames: number,
): { tracks: TrackType[]; trackIndex: number } =>
  findAvailableAudioTrack(tracks, items, "voiceover", from, durationInFrames);

/**
 * Filenames stamped on recordings by `commit-voiceover.ts`, which builds
 * `${clipLabel-slug}-${Date.now()}.webm` from a `VO <n>` label set in
 * `voiceover-provider.tsx`.
 *
 * Recognising the stamp is what lets a recording keep its identity when it is
 * not sitting on a voiceover-kind row — which is now the normal case, since the
 * audio rows collapsed into one lane and a clip lands on whichever row has
 * space. The backend can also place a voiceover on a generic audio row.
 *
 * A user-uploaded file named exactly like this would be mistaken for a
 * recording. The cost is cosmetic — clip colour and a hidden filename — and the
 * shape is specific enough that it is not worth a schema field to avoid.
 */
const RECORDED_VOICEOVER_FILENAME = /^vo-\d+-\d+\.webm$/i;

export const isRecordedVoiceoverFilename = (
  filename: string | null | undefined,
): boolean =>
  typeof filename === "string" &&
  RECORDED_VOICEOVER_FILENAME.test(filename.trim());

/** Check if a given item ID belongs to a voiceover track */
export const isItemOnVoiceoverTrack = (
  tracks: TrackType[],
  itemId: string,
): boolean => {
  return tracks.some((t) => isVoiceoverTrack(t) && t.items.includes(itemId));
};

/**
 * Hook version for use in components.
 *
 * Pass the item's asset filename where you have it: the track a clip sits on is
 * no longer a reliable signal on its own (see
 * `isRecordedVoiceoverFilename`), and without it a recording renders as an
 * ordinary audio clip — wrong colour, and its generated filename on show.
 */
export const useIsVoiceoverItem = (
  tracks: TrackType[],
  itemId: string,
  assetFilename?: string | null,
): boolean => {
  return useMemo(
    () =>
      isRecordedVoiceoverFilename(assetFilename) ||
      isItemOnVoiceoverTrack(tracks, itemId),
    [tracks, itemId, assetFilename],
  );
};
