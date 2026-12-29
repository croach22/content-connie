import { useEffect, useRef } from "react";
import type { PlayerRef } from "@remotion/player";
import type { VoiceoverClip } from "./voiceover-track";

/**
 * Manages audio playback for VO clips in sync with the Remotion player.
 * Creates an <audio> element per clip and syncs play/pause/seek.
 */
export const VoiceoverAudioPlayback: React.FC<{
  clips: VoiceoverClip[];
  playerRef: React.RefObject<PlayerRef | null>;
  fps: number;
  muted: boolean;
}> = ({ clips, playerRef, fps, muted }) => {
  const audioRefs = useRef<Map<string, HTMLAudioElement>>(new Map());

  // Create/destroy audio elements when clips change
  useEffect(() => {
    const current = audioRefs.current;
    const clipIds = new Set(clips.map((c) => c.id));

    // Remove audio elements for deleted clips
    for (const [id, audio] of current) {
      if (!clipIds.has(id)) {
        audio.pause();
        audio.src = "";
        current.delete(id);
      }
    }

    // Create audio elements for new clips
    for (const clip of clips) {
      if (clip.audioUrl && !current.has(clip.id)) {
        const audio = new Audio(clip.audioUrl);
        audio.preload = "auto";
        current.set(clip.id, audio);
      }
    }
  }, [clips]);

  // Sync play/pause/seek with player
  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;

    const syncAudio = () => {
      const currentFrame = player.getCurrentFrame();
      const isPlaying = player.isPlaying();

      for (const clip of clips) {
        const audio = audioRefs.current.get(clip.id);
        if (!audio || !clip.audioUrl) continue;

        audio.muted = muted;

        const clipEnd = clip.from + clip.durationFrames;
        const isInRange = currentFrame >= clip.from && currentFrame < clipEnd;

        if (isPlaying && isInRange) {
          const offsetSeconds = (currentFrame - clip.from) / fps;
          // Only seek if audio is out of sync by more than 0.15s
          if (Math.abs(audio.currentTime - offsetSeconds) > 0.15) {
            audio.currentTime = offsetSeconds;
          }
          if (audio.paused) audio.play().catch(() => {});
        } else {
          if (!audio.paused) audio.pause();
        }
      }
    };

    const onPause = () => {
      for (const audio of audioRefs.current.values()) {
        audio.pause();
      }
    };

    player.addEventListener("frameupdate", syncAudio);
    player.addEventListener("play", syncAudio);
    player.addEventListener("pause", onPause);
    player.addEventListener("seeked", syncAudio);

    return () => {
      player.removeEventListener("frameupdate", syncAudio);
      player.removeEventListener("play", syncAudio);
      player.removeEventListener("pause", onPause);
      player.removeEventListener("seeked", syncAudio);
      for (const audio of audioRefs.current.values()) {
        audio.pause();
      }
    };
  }, [clips, playerRef, fps, muted]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      for (const audio of audioRefs.current.values()) {
        audio.pause();
        audio.src = "";
      }
      audioRefs.current.clear();
    };
  }, []);

  return null;
};
