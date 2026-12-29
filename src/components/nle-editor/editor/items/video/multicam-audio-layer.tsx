import { useMemo } from "react";
import { Audio, useVideoConfig } from "remotion";
import { RequireCachedAsset } from "../../caching/require-cached-asset";
import { usePlaybackUrl } from "../../utils/find-asset-by-id";
import { volumeFn } from "../../utils/volume-fn";
import type { EditorStarterAsset } from "../../assets/assets";
import { VideoItem } from "./video-item-type";

// Plays a multicam group's master recorder under a linked take. The master
// source time is the take's own source in-point plus the live camera's offset
// onto the shared session clock, so audio stays aligned through trims, ripples
// and angle switches with nothing stored beyond the multicam link — the take is
// a single unit that carries its own sound.
//
// The parent (VideoLayer) resolves and passes masterAsset so this component's
// hooks are unconditional; it renders this only when the take has master audio.
export const MulticamAudioLayer = ({
  item,
  masterAsset,
  trackMuted,
}: {
  item: VideoItem;
  masterAsset: EditorStarterAsset;
  trackMuted: boolean;
}) => {
  const { fps } = useVideoConfig();
  const src = usePlaybackUrl(masterAsset);

  // The take's own audio settings drive the master, because the recorder IS
  // this clip's sound — VideoLayer mutes the camera whenever a master exists,
  // so a volume or fade set on the clip would otherwise apply to nothing.
  const volume = useMemo(
    () =>
      volumeFn({
        fps,
        audioFadeInDurationInSeconds: item.audioFadeInDurationInSeconds,
        audioFadeOutDurationInSeconds: item.audioFadeOutDurationInSeconds,
        durationInFrames: item.durationInFrames,
        decibelAdjustment: item.decibelAdjustment,
      }),
    [
      fps,
      item.audioFadeInDurationInSeconds,
      item.audioFadeOutDurationInSeconds,
      item.durationInFrames,
      item.decibelAdjustment,
    ],
  );

  if (!src) return null;

  const cam = item.multicam?.cameras.find((c) => c.assetId === item.assetId);
  const offsetSeconds = cam?.offsetSeconds ?? 0;
  // Source in-point on the master; the wrapping Sequence bounds the length to
  // this take's duration, so only the start offset is needed here.
  const trimBefore = Math.max(
    0,
    Math.round((item.videoStartFromInSeconds + offsetSeconds) * fps),
  );

  return (
    <RequireCachedAsset asset={masterAsset}>
      <Audio
        src={src}
        trimBefore={trimBefore}
        pauseWhenBuffering
        useWebAudioApi
        volume={volume}
        muted={trackMuted}
        playbackRate={item.playbackRate}
        crossOrigin={src.startsWith("blob:") ? undefined : "anonymous"}
      />
    </RequireCachedAsset>
  );
};
