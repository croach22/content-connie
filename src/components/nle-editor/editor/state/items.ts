import { FEATURE_AUDIO_WAVEFORM_FOR_VIDEO_ITEM } from "../flags";
import { EditorStarterItem } from "../items/item-type";
import { FILMSTRIP_HEIGHT_IF_THERE_IS_AUDIO } from "../timeline/timeline-item/timeline-item-film-strip";
import { WAVEFORM_HEIGHT } from "../timeline/timeline-item/timeline-item-waveform";
import { isAudioTrack } from "../tracks/track-kinds";
import { getMainTrackIndex } from "../utils/magnetic-timeline";
import { TrackType } from "./types";

const DEFAULT_TRACK_HEIGHT = 32;
/** Height of any audio track row (voiceover/sounds/music). */
const AUDIO_TRACK_HEIGHT = 64;
/** Smallest row a header drag can make. */
export const MIN_TRACK_HEIGHT = 24;

const getItemHeight = (item: EditorStarterItem, isOnAudioTrack?: boolean) => {
  if (item.type === "video") {
    return (
      FILMSTRIP_HEIGHT_IF_THERE_IS_AUDIO +
      2 +
      (FEATURE_AUDIO_WAVEFORM_FOR_VIDEO_ITEM ? WAVEFORM_HEIGHT : 0)
    );
  }
  if (item.type === "audio") {
    return isOnAudioTrack
      ? AUDIO_TRACK_HEIGHT
      : FILMSTRIP_HEIGHT_IF_THERE_IS_AUDIO;
  }
  if (
    // Type safety check, add item types that don't have a waveform here
    item.type === "captions" ||
    item.type === "gif" ||
    item.type === "text" ||
    item.type === "solid" ||
    item.type === "image"
  ) {
    return DEFAULT_TRACK_HEIGHT;
  }

  throw new Error("Invalid item type: " + (item satisfies never));
};

export const getTrackHeight = ({
  track,
  items,
}: {
  track: TrackType;
  items: Record<string, EditorStarterItem>;
}) => {
  const onAudioTrack = isAudioTrack(track);

  // A dragged height wins; items fill whatever row they get.
  if (track.height) {
    return Math.max(MIN_TRACK_HEIGHT, track.height) + TRACK_PADDING;
  }

  if (track.items.length === 0) {
    return (
      (onAudioTrack ? AUDIO_TRACK_HEIGHT : DEFAULT_TRACK_HEIGHT) + TRACK_PADDING
    );
  }

  return (
    track.items.reduce(
      (acc, itemId) =>
        Math.max(acc, getItemHeight(items[itemId], onAudioTrack)),
      0,
    ) + TRACK_PADDING
  );
};

export const getTrackLayoutHeight = ({
  track,
  items,
  trackIndex,
  tracks,
}: {
  track: TrackType;
  items: Record<string, EditorStarterItem>;
  trackIndex: number;
  tracks: TrackType[];
}) => {
  const baseHeight = getTrackHeight({ track, items });

  if (track.items.length > 0) {
    return baseHeight;
  }

  const mainTrackIndex = getMainTrackIndex(tracks);
  if (trackIndex < mainTrackIndex) {
    const mainTrack = tracks[mainTrackIndex];
    if (mainTrack) {
      const mainHeight = getTrackHeight({ track: mainTrack, items });
      const collapsedHeight = Math.round(mainHeight / 3);
      return Math.max(baseHeight, collapsedHeight);
    }
  }

  return baseHeight;
};

export const TRACK_DIVIDER_HEIGHT = 1;
export const TRACK_PADDING = 2;
