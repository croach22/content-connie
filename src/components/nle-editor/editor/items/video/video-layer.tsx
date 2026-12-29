import React, { useMemo, useCallback } from "react";
import { Video } from "@remotion/media";
import {
  getRemotionEnvironment,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import KeyframeTile from "@/components/keyframe-tile";
import { useSpriteSheets } from "@/hooks/use-sprites";
import { RequireCachedAsset } from "../../caching/require-cached-asset";
import { usePlaybackUrl } from "../../utils/find-asset-by-id";
import { useAssetFromItem, useAssets } from "../../utils/use-context";
import { useCroppableLayer } from "../croppable-layer";
import { usePlayerScrubContext } from "../../context/player-scrub-context";
import { volumeFn } from "../../utils/volume-fn";
import { deleteCachedAsset } from "../../caching/indexeddb";
import { BackgroundBlurLayer } from "./background-blur-layer";
import { SplitViewLayer } from "./split-view-layer";
import {
  calculateFadeInOpacity,
  calculateFadeOutOpacity,
} from "./calculate-fade";
import { SplitPane, VideoItem } from "./video-item-type";
import { MulticamAudioLayer } from "./multicam-audio-layer";
import { frameItem } from "./framing-at";
import { GradeSvgFilter, gradeFilterCss } from "./grade-filter";

export const VideoLayer = ({
  item,
  trackMuted,
  cropBackground,
}: {
  item: VideoItem;
  trackMuted: boolean;
  cropBackground: boolean;
}) => {
  if (item.type !== "video") {
    throw new Error("Item is not a video");
  }

  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();

  const volume = useMemo(() => {
    return volumeFn({
      fps,
      audioFadeInDurationInSeconds: item.audioFadeInDurationInSeconds,
      audioFadeOutDurationInSeconds: item.audioFadeOutDurationInSeconds,
      durationInFrames: item.durationInFrames,
      decibelAdjustment: item.decibelAdjustment,
    });
  }, [
    item.audioFadeInDurationInSeconds,
    item.audioFadeOutDurationInSeconds,
    item.decibelAdjustment,
    item.durationInFrames,
    fps,
  ]);

  const asset = useAssetFromItem(item);
  const src = usePlaybackUrl(asset);
  const isBlob = src?.startsWith("blob:") ?? false;
  const { assets } = useAssets();

  const playerScrubContext = usePlayerScrubContext();

  // Handle video playback errors - log and clean up corrupted cache for next time
  const handleVideoError = useCallback(
    async (error: Error) => {
      console.error(
        "Video playback error:",
        error.message,
        "for asset:",
        asset.id,
      );

      // If this was a blob error, delete cache for next time but don't try to recover now
      if (isBlob) {
        console.log("Deleting corrupted blob cache for asset:", asset.id);
        try {
          await deleteCachedAsset({ assetId: asset.id });
          // Don't switch sources mid-playback - let validation handle it on next load
        } catch (deleteError) {
          console.error("Failed to delete corrupted cache:", deleteError);
        }
      }
    },
    [asset.id, isBlob],
  );
  // The media engine falls back to OffthreadVideo (a plain element) when it
  // can't process a source; log and let the fallback take over.
  const handleMediaError = useCallback((error: Error): "fallback" => {
    console.warn("Media engine error, falling back to element:", error.message);
    return "fallback";
  }, []);

  const isScrubbingThisItem =
    playerScrubContext.overlayState.isVisible &&
    playerScrubContext.overlayState.itemId === item.id &&
    !!playerScrubContext.overlayState.trickplayUrl;

  const { data: previewSheets } = useSpriteSheets(
    isScrubbingThisItem
      ? playerScrubContext.overlayState.trickplayUrl || undefined
      : undefined,
    playerScrubContext.overlayState.trickplayDurationInSeconds,
  );

  const opacity = useMemo(() => {
    const inOpacity = calculateFadeInOpacity({
      currentFrame: frame,
      fadeInDurationInSeconds: item.fadeInDurationInSeconds,
      framesPerSecond: fps,
    });
    const outOpacity = calculateFadeOutOpacity({
      currentFrame: frame,
      fadeOutDurationInSeconds: item.fadeOutDurationInSeconds,
      framesPerSecond: fps,
      totalDurationInFrames: durationInFrames,
    });
    return inOpacity * outOpacity * item.opacity;
  }, [
    item.fadeInDurationInSeconds,
    fps,
    frame,
    item.opacity,
    durationInFrames,
    item.fadeOutDurationInSeconds,
  ]);

  // Aim at the middle of the frame rather than its leading edge. Remotion seeks the
  // media element to expectedFrame/fps exactly, and at 30fps a frame boundary is never a
  // whole microsecond — the element resolves the seek one frame low and shows the frame
  // before the one asked for.
  //
  // Preview only: the render path resolves timestamps differently and is already correct,
  // so it keeps the untouched value until that's been measured too.
  const seekOffsetInFrames = getRemotionEnvironment().isRendering ? 0 : 0.5;

  // Reframe now stores framing over time on ONE item rather than one item per
  // chapter, so the geometry and layout this frame should use are not
  // necessarily the item's own. With no keyframes this returns `item` itself,
  // which is every clip that has never been reframed.
  //
  // Resolved by FRAME, not by accumulated time: a keyframe takes effect on the
  // frame that contains its source time, which is the frame the element shows
  // the new shot on. See keyframeStartFrame.
  const framed = frameItem({ item, frame, fps });

  const { innerStyle, outerStyle } = useCroppableLayer({
    item: framed,
    rotation: item.rotation,
    opacity,
    borderRadius: item.borderRadius,
    cropBackground,
  });
  const gradedStyle = useMemo(
    () =>
      item.grade
        ? {
            ...innerStyle,
            filter: gradeFilterCss(item.grade, item.id),
          }
        : innerStyle,
    [innerStyle, item.grade, item.id],
  );

  // Item starts land exactly on a boundary, so the nudge above is visible whenever an
  // item also starts on a source cut: its first frames would otherwise render the last
  // frame of the *previous* shot under the new crop.
  const trimBase = item.videoStartFromInSeconds * fps;
  const startFrom = trimBase + seekOffsetInFrames;
  // The end bound stays on the exact boundary. Nudging it too would let this sub-item
  // reach into the next shot's first frame and flash it for a frame under this crop.
  const trimAfter = trimBase + item.durationInFrames;

  // A linked multicam take carries its master recorder in its `multicam` link.
  // When present, the recorder is the sound: the camera's own audio is muted and
  // MulticamAudioLayer plays the master, derived from this take's source time.
  const masterAudioId = item.multicam?.audio?.assetId;
  const masterAudioAsset = masterAudioId ? assets[masterAudioId] : undefined;
  const cameraMuted = trackMuted || masterAudioAsset !== undefined;
  const masterAudio =
    masterAudioAsset !== undefined ? (
      <MulticamAudioLayer
        item={item}
        masterAsset={masterAudioAsset}
        trackMuted={trackMuted}
      />
    ) : null;

  // Painted before the clip itself so it sits behind it. Fills the whole
  // composition, not the item box, so it covers the letterbox/pillarbox bars
  // that contain-fitting the clip leaves behind. Shares startFrom/trimAfter with
  // the foreground so the seek nudge above keeps both copies on the same frame.
  const background =
    framed.backgroundBlur && src && !cropBackground ? (
      <BackgroundBlurLayer
        src={src}
        trimBefore={startFrom}
        trimAfter={trimAfter}
        playbackRate={item.playbackRate}
        opacity={opacity}
        isBlob={isBlob}
      />
    ) : null;

  // Split replaces the single-frame path outright: two crops of this source,
  // one per half of the canvas. The panes tile the whole composition, so there
  // are no bars left for a blurred fill and the item's own box is unused.
  if (framed.splitView && src) {
    // A multicam pane can show another camera: same moment, that camera's
    // source, shifted by the difference between the two cameras' offsets.
    const paneSource = (pane: SplitPane) => {
      const cameras = item.multicam?.cameras;
      if (!pane.assetId || pane.assetId === item.assetId || !cameras) {
        return undefined;
      }
      const own = cameras.find((c) => c.assetId === item.assetId);
      const other = cameras.find((c) => c.assetId === pane.assetId);
      const otherSrc = assets[pane.assetId]?.remoteUrl;
      if (!own || !other || !otherSrc) return undefined;
      const shift = (own.offsetSeconds - other.offsetSeconds) * fps;
      return {
        src: otherSrc,
        trimBefore: Math.max(0, startFrom + shift),
        trimAfter: trimAfter + shift,
      };
    };
    return (
      <>
        {masterAudio}
        <SplitViewLayer
          src={src}
          split={framed.splitView}
          topSource={paneSource(framed.splitView.top)}
          bottomSource={paneSource(framed.splitView.bottom)}
          trimBefore={startFrom}
          trimAfter={trimAfter}
          playbackRate={item.playbackRate}
          volume={volume}
          muted={cameraMuted}
          opacity={opacity}
          isBlob={isBlob}
        />
      </>
    );
  }

  if (isScrubbingThisItem && previewSheets) {
    return (
      <>
        {item.grade && <GradeSvgFilter grade={item.grade} itemId={item.id} />}
        {background}
        <div style={outerStyle}>
          <KeyframeTile
            sheets={previewSheets}
            time={playerScrubContext.overlayState.currentTime}
            style={gradedStyle}
          />
        </div>
      </>
    );
  }

  if (isScrubbingThisItem && !previewSheets) {
    return <div style={outerStyle} />;
  }

  if (!src) {
    return <div style={outerStyle} />;
  }

  return (
    <>
      {masterAudio}
      {item.grade && <GradeSvgFilter grade={item.grade} itemId={item.id} />}
      {background}
      <div style={outerStyle}>
        <RequireCachedAsset asset={asset}>
          <Video
            src={src}
            trimBefore={startFrom}
            trimAfter={trimAfter}
            premountFor={fps}
            volume={volume}
            muted={cameraMuted}
            playbackRate={item.playbackRate}
            style={gradedStyle}
            objectFit="cover"
            onError={handleMediaError}
            fallbackOffthreadVideoProps={{
              acceptableTimeShiftInSeconds: 3.5,
              pauseWhenBuffering: true,
              useWebAudioApi: true,
              crossOrigin: isBlob ? undefined : "anonymous",
              onError: handleVideoError,
            }}
          />
        </RequireCachedAsset>
      </div>
    </>
  );
};
