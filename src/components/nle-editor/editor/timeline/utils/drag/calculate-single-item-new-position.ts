import { EditorStarterItem } from "../../../items/item-type";
import { TrackType } from "../../../state/types";
import { isAudioTrack } from "../../../tracks/track-kinds";
import { clamp } from "../../../utils/clamp";
import { overlapsLeft, overlapsRight } from "./collision";
import { MoveTrackOffsetResult } from "./get-track-offset";
import { getMainTrackIndex } from "../../../utils/magnetic-timeline";

const findAvailableTrack = ({
  tracks,
  items,
  durationInFrames,
  from,
  primaryTrackIndex,
  excludeTrackIndex,
  itemId,
}: {
  tracks: TrackType[];
  items: Record<string, EditorStarterItem>;
  durationInFrames: number;
  from: number;
  primaryTrackIndex: number;
  excludeTrackIndex: number;
  itemId: string;
}): number | null => {
  const sourceIsAudio = isAudioTrack(tracks[excludeTrackIndex]);
  for (let i = 0; i < tracks.length; i++) {
    if (i === primaryTrackIndex || i === excludeTrackIndex) {
      continue;
    }
    // Don't cross between audio and visual tracks. Items can move freely
    // among the audio kinds (voiceover/sounds/music) but cannot land on
    // a visual layer (or vice versa).
    if (isAudioTrack(tracks[i]) !== sourceIsAudio) {
      continue;
    }

    const overlaps = tracks[i].items.some((otherId) => {
      if (otherId === itemId) {
        return false;
      }
      const other = items[otherId];
      if (!other) {
        return false;
      }

      return (
        overlapsLeft({ item: other, from }) ||
        overlapsRight({ item: other, from, durationInFrames })
      );
    });

    if (!overlaps) {
      return i;
    }
  }

  return null;
};

export const calculateSingleItemNewPosition = ({
  durationInFrames,
  initialFrom,
  trackIndex,
  tracks,
  itemId,
  items,
  trackOffsetResult,
  frameOffset,
}: {
  durationInFrames: number;
  initialFrom: number;
  trackIndex: number;
  itemId: string;
  tracks: TrackType[];
  items: Record<string, EditorStarterItem>;
  trackOffsetResult: MoveTrackOffsetResult;
  frameOffset: number;
}): {
  track: number;
  from: number;
} | null => {
  const numberOfTracks = tracks.length;

  let newTrack = clamp({
    min: 0,
    max: numberOfTracks - 1,
    value: trackIndex + trackOffsetResult.trackOffset,
  });

  // Prevent dragging between audio and visual tracks. Audio items can hop
  // freely between voiceover/sounds/music; visuals can move between A-Roll
  // and overlay layers — but the two groups can't cross.
  const sourceIsAudio = isAudioTrack(tracks[trackIndex]);
  const targetIsAudio = isAudioTrack(tracks[newTrack]);
  if (sourceIsAudio !== targetIsAudio) {
    newTrack = trackIndex;
  }

  const newFrom = Math.max(0, frameOffset + initialFrom);

  const otherItemsOnTrack = tracks[newTrack].items.filter((i) => i !== itemId);

  const primaryTrackIndex = getMainTrackIndex(tracks);

  const hasCollision = otherItemsOnTrack.some((otherItemId) => {
    const other = items[otherItemId];
    if (!other) {
      return false;
    }

    return (
      overlapsLeft({ item: other, from: newFrom }) ||
      overlapsRight({
        item: other,
        from: newFrom,
        durationInFrames,
      })
    );
  });

  // On the A-Roll (primary) and any audio track we allow overlaps.
  const isPrimaryTrack = newTrack === primaryTrackIndex;
  if (isPrimaryTrack || isAudioTrack(tracks[newTrack])) {
    return {
      track: newTrack,
      from: newFrom,
    };
  }

  if (!hasCollision) {
    return {
      track: newTrack,
      from: newFrom,
    };
  }

  const availableTrack = findAvailableTrack({
    tracks,
    items,
    durationInFrames,
    from: newFrom,
    primaryTrackIndex,
    excludeTrackIndex: newTrack,
    itemId,
  });

  if (availableTrack !== null) {
    return {
      track: availableTrack,
      from: newFrom,
    };
  }

  // Let downstream magnetic handling move the clip into a fresh layer if needed.
  return {
    track: newTrack,
    from: newFrom,
  };
};
