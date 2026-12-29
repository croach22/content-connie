import { CallbackListener, Player, PlayerRef } from "@remotion/player";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import { MIN_TIMELINE_DURATION_IN_SECONDS } from "../utils/get-visible-frames";
import {
  getShuttleRate,
  subscribeToShuttleRate,
} from "../utils/shuttle-rate";
import { MainComposition, MainCompositionProps } from "./composition";

export const RemotionPlayer = ({
  playerRef,
  loop,
  compositionHeight,
  compositionWidth,
  durationInFrames,
  fps,
}: {
  playerRef: React.RefObject<PlayerRef | null>;
  loop: boolean;
  compositionWidth: number;
  compositionHeight: number;
  durationInFrames: number;
  fps: number;
}) => {
  // Set by the J/K/L keys; negative plays in reverse.
  const playbackRate = useSyncExternalStore(
    subscribeToShuttleRate,
    getShuttleRate,
    getShuttleRate,
  );
  const [shouldShowPlayerControls, setShouldShowPlayerControls] =
    useState(false);

  useEffect(() => {
    const current = playerRef.current;

    if (!current) {
      return;
    }

    const handleFullscreenChange: CallbackListener<"fullscreenchange"> = (
      event,
    ) => {
      setShouldShowPlayerControls(event.detail.isFullscreen);
    };

    current.addEventListener("fullscreenchange", handleFullscreenChange);

    return () => {
      current.removeEventListener("fullscreenchange", handleFullscreenChange);
    };
  }, [playerRef]);

  const inputProps: MainCompositionProps = useMemo(() => {
    return {
      playerRef,
    };
  }, [playerRef]);

  const style = useMemo(() => {
    return {
      width: "100%",
      overflow: "visible",
      height: "100%",
    };
  }, []);

  const browserMediaControlsBehavior = useMemo(() => {
    return { mode: "register-media-session" } as const;
  }, []);

  const durationInFramesToUse = useMemo(() => {
    // If there are no items, we still allow the timeline to be scrubbed
    if (durationInFrames === 0) {
      return MIN_TIMELINE_DURATION_IN_SECONDS * fps;
    }

    return durationInFrames;
  }, [durationInFrames, fps]);

  const handlePlayerRef = useCallback(
    (instance: PlayerRef | null) => {
      (playerRef as React.MutableRefObject<PlayerRef | null>).current =
        instance;
    },
    [playerRef],
  );

  // Ensure dimensions are positive to prevent Remotion Player errors
  const safeCompositionWidth = Math.max(1, compositionWidth);
  const safeCompositionHeight = Math.max(1, compositionHeight);

  return (
    <Player
      ref={handlePlayerRef}
      component={MainComposition}
      durationInFrames={durationInFramesToUse}
      compositionHeight={safeCompositionHeight}
      compositionWidth={safeCompositionWidth}
      controls={shouldShowPlayerControls}
      fps={fps}
      style={style}
      inputProps={inputProps}
      loop={loop}
      playbackRate={playbackRate}
      overflowVisible
      moveToBeginningWhenEnded={false}
      browserMediaControlsBehavior={browserMediaControlsBehavior}
      acknowledgeRemotionLicense
      // Default is 5; voice + premounted next clip + song + clip audio exceeds it and crashes the preview.
      numberOfSharedAudioTags={12}
      // Keep the hardware audio context running across pauses and buffer
      // blips: suspending it costs a full audio-device restart on resume
      // (~750ms on macOS, worse on Bluetooth), which froze playback at every
      // clip boundary. With this flag, "suspend" just mutes a gain node.
      _experimentalKeepAudioContextAlive
    />
  );
};
