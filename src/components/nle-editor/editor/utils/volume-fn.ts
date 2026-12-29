import { decibelToGain, MIN_VOLUME_DB } from "./decibels";
import { getAudioFadeMultiplier } from "./get-audio-fade-multiplier";

// Gain offset at a frame from sorted keyframes: holds outside them, linear in dB between.
export const keyframeDb = (
  keyframes: { frame: number; db: number }[] | undefined,
  frame: number,
) => {
  if (!keyframes?.length) return 0;
  if (frame <= keyframes[0].frame) return keyframes[0].db;
  for (let i = 1; i < keyframes.length; i++) {
    const a = keyframes[i - 1];
    const b = keyframes[i];
    if (frame <= b.frame) {
      return b.frame === a.frame
        ? b.db
        : a.db + ((b.db - a.db) * (frame - a.frame)) / (b.frame - a.frame);
    }
  }
  return keyframes[keyframes.length - 1].db;
};

export const volumeFn =
  ({
    fps,
    audioFadeInDurationInSeconds,
    audioFadeOutDurationInSeconds,
    durationInFrames,
    decibelAdjustment,
    volumeKeyframes,
  }: {
    fps: number;
    audioFadeInDurationInSeconds: number;
    audioFadeOutDurationInSeconds: number;
    durationInFrames: number;
    decibelAdjustment: number;
    volumeKeyframes?: { frame: number; db: number }[];
  }) =>
  (frame: number) => {
    const fadeMultiplier = getAudioFadeMultiplier({
      frame,
      fadeInFrames: audioFadeInDurationInSeconds * fps,
      fadeOutFrames: audioFadeOutDurationInSeconds * fps,
      durationInFrames: durationInFrames,
    });

    // Combine fade effect with volume adjustment (-60 dB stays silent whatever the keyframes say)
    const baseVolume =
      decibelAdjustment === MIN_VOLUME_DB
        ? 0
        : decibelToGain(decibelAdjustment + keyframeDb(volumeKeyframes, frame));
    const finalVolume = baseVolume * fadeMultiplier;
    return finalVolume;
  };
